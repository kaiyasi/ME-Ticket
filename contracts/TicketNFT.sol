// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/metatx/ERC2771Context.sol";
import "./MeTicketRegistry.sol";

/// @title ME Ticket — NFT ticket with fair single lottery (BEACON)
/// @notice Locked plan rules implemented here. Defaults are the locked rules;
/// the 8 organizer-selector options are chosen by the organizer BEFORE the
/// event and only change behaviour when explicitly enabled. When not chosen,
/// the default is: single draw, single pool, no guarantee, no commitment.
/// @dev MEC is the native token on ME Network, so payment is msg.value.
/// @dev Fans act either directly or through the registry's trusted
/// forwarder (MeRelay, ERC-2771): the ME Ticket backend verifies the fan's
/// ME Pass signature and KYC level off-chain, then relays the call with the
/// fan's address appended. Organizer-only functions never accept a relayed
/// caller (see _checkOwner).
contract TicketNFT is ERC721URIStorage, Ownable, ReentrancyGuard, ERC2771Context {
    // ---- Constants (locked rules) ----
    uint256 public constant REGISTRATION_WINDOW = 48 hours;
    uint256 public constant CLAIM_WINDOW = 24 hours;
    uint256 private constant TRANSFER_COOLDOWN = 24 hours;
    uint256 public constant BASE_WEIGHT_BPS = 10_000; // 100%
    uint256 public constant MISS_TWEAK_BPS = 200; // +2% per miss (locked range 1-3%)
    uint256 public constant WEIGHT_CAP_BPS = 15_000; // priority tweak cap
    uint256 public constant NO_SHOW_DEDUCT_BPS = 500; // -5%, no floor
    uint256 public constant ROYALTY_BPS = 500; // 5% transfer royalty to organizer
    uint256 public constant BLIND_BOX_BPS = 500; // ~5% of total tickets

    // ---- Ticket bundles (organizer selector `ticketBundle`) ----
    // Chosen by the organizer BEFORE the event; default (contract) is off.
    // For the ME Live 2026 demo the organizer turned it ON. A bundle is
    // an MEC add-on on top of the ticket face value, chosen at
    // registration, paid together with the claim, and refunded in full
    // (ticket + bundle) on return / cancellation. The bundle never
    // affects the draw: same pool, same winners, same weights.
    uint8 public constant BUNDLE_NONE = 0; // ticket only
    uint8 public constant BUNDLE_TRANSPORT = 1; // ticket + transport
    uint8 public constant BUNDLE_LODGING = 2; // ticket + lodging
    uint8 public constant BUNDLE_TRANSPORT_LODGING = 3; // ticket + transport + lodging
    uint8 public constant BUNDLE_FULL = 4; // ticket + transport + lodging + food/travel
    uint256 public constant BUNDLE_TRANSPORT_ADDON = 0.3 ether; // MEC
    uint256 public constant BUNDLE_LODGING_ADDON = 0.8 ether; // MEC
    uint256 public constant BUNDLE_FULL_ADDON = 1.6 ether; // MEC
    // Transport + lodging = 0.3 + 0.8 = 1.1 MEC; full = 0.3 + 0.8 + 0.5 = 1.6 MEC.

    string private constant DYNAMIC_URI_PREFIX = "ipfs://meticket/dynamic/";
    string private constant COLLECTIBLE_URI_PREFIX = "ipfs://meticket/collectible/";
    string private constant BLIND_BOX_HIDDEN_URI = "ipfs://meticket/blindbox/hidden";

    // ---- Organizer selector: 8 options, chosen before the event ----
    struct OrganizerOptions {
        bool multiRoundDraw; // default false -> single draw only
        bool split8020; // default false -> single pool
        bool guarantee; // default false -> no guaranteed win
        bool commitmentDraw; // default false -> no commitment required
        bool ticketBundle; // ticket + transport/lodging/food/travel
        bool fragmentation; // ticket fragmentation
        bool rental; // ticket rental
        bool seasonPass; // cross-event season pass
    }
    OrganizerOptions public options;

    // ---- Event config ----
    address public organizer;
    uint256 public totalTickets;
    uint256 public generalTickets; // totalTickets - blindBoxCount
    uint256 public blindBoxCount; // ~5% of total, fixed at creation
    uint256 public ticketPrice; // MEC (native), face value
    uint256 public blindBoxPrice; // cheaper than general
    bytes32 public publishedSeed; // published in advance; draw is recomputable
    bytes32 public drawRandomness; // keccak256(publishedSeed, blockhash)
    uint256 public registrationDeadline;
    uint256 public claimDeadline;
    bool public drawn;
    uint256 public drawRounds;
    bool public cancelled;
    bool public blindBoxRevealed;
    uint256 public generalClaimed;
    uint256 public blindBoxClaimed;

    // ---- Registrants ----
    struct Registrant {
        bytes32 meId;
        address wallet;
        uint256 groupId;
        uint8 bundle; // 0 = ticket only, 1-4 = bundle chosen at registration
        bool isWinner;
        uint256 waitlistPosition; // legacy, always 0 — use waitlistPositionOf(); kept for ABI stability
        bool claimed;
        bool checkedIn;
        bool noShow;
        bool dropped; // won, then returned the ticket or let the claim expire: never re-enters the waitlist
        bool exists;
    }
    mapping(bytes32 => Registrant) public registrants;
    bytes32[] public registrantIds;
    mapping(uint256 => bytes32[]) public groupMembers;
    uint256[] public groupIds;
    uint256 private nextGroupId = 1;

    // ---- On-chain weighting per ME ID (scoped) ----
    // Weights live in the shared MeTicketRegistry so they carry over to the
    // next event, inside the reward scope the organizer chose. The default
    // scope is the organizer's whole programme; onlyOwner can point this
    // event at a series, at itself, or at the global pool instead.
    IMeTicketRegistry public immutable registry;
    bytes32 public scopeId;
    string public scopeLabel; // organizer-facing name for the reward group
    // Weighted draw order of group indices, stored at draw time. The
    // waitlist is derived from it (weights change after the draw, so the
    // order cannot be recomputed from live weights). uint32 packs 8/slot.
    uint32[] private drawOrder;

    // ---- Draw results ----
    // NOTE (gas, fixed 2026-12-03): the waitlist is NOT materialised in
    // storage during the draw. Writing ~900 waitlist entries (one SSTORE
    // per member, plus a waitlistPosition write per member) made
    // drawWinners() run out of gas at the 100-ticket / 1,000-registrant
    // demo scale. Instead the waitlist is derived from the shuffled group
    // order (recomputable from drawRandomness) minus the winner set:
    // getWaitlist() / waitlistPositionOf() compute it on demand (view
    // calls cost no gas off-chain), and _promoteNext() scans for the
    // first non-winner. The draw tx now only writes winner state and the
    // per-member miss weight tweak.
    bytes32[] public winnerIds;
    uint256 public droppedCount; // winners who returned / let the claim expire
    // Blind-box status, fixed at draw time: the last blindBoxCount winners
    // of the draw. (Fixed 2026-12-03: it used to be positional in
    // winnerIds, so _removeWinner's swap could move a winner in or out of
    // the blind-box set when someone else returned / expired a ticket.
    // A promoted winner inherits the vacated seat's status instead.)
    mapping(bytes32 => bool) private blindBoxOf;

    // ---- Tickets (lazy mint on claim) ----
    uint256 private nextTokenId = 1;
    mapping(uint256 => bytes32) public tokenMeId;
    mapping(uint256 => uint256) public tokenPricePaid;
    mapping(uint256 => uint8) public tokenBundle; // bundle on the ticket (0 = ticket only)
    mapping(uint256 => bool) public tokenIsBlindBox;
    mapping(uint256 => uint256) public tokenTransferCount;
    // Cooldown: after a transfer the ticket cannot be returned for 24h
    // (it can never be transferred again: once only).
    mapping(uint256 => uint256) private tokenTransferredAt;
    mapping(uint256 => bool) public tokenRefunded;
    uint256[] public mintedTokenIds;
    // O(1) one-person-one-ticket check. (Fixed 2026-12-03: the old
    // _holdsTicket scanned all minted tokens per call, and _promoteNext
    // did not check it at all — a waitlisted person who had received a
    // transferred ticket could be promoted and claim a second ticket.
    // The derived waitlist, promotion, and claim all consult this map.)
    mapping(bytes32 => bool) private holdsTicket;

    // ---- Events ----
    event Registered(bytes32 indexed meId, address indexed wallet, uint256 groupId);
    event BundleChosen(bytes32 indexed meId, uint8 bundle);
    event Drawn(bytes32 indexed randomness, uint256 winners, uint256 waitlist);
    event Claimed(bytes32 indexed meId, uint256 indexed tokenId, uint256 price);
    event ClaimExpired(bytes32 indexed meId, bytes32 indexed promotedMeId);
    event Transferred(uint256 indexed tokenId, address indexed from, address indexed to, uint256 royalty);
    event Returned(uint256 indexed tokenId, bytes32 indexed promotedMeId);
    event CheckedIn(uint256 indexed tokenId, bytes32 indexed meId);
    event NoShowSettled(bytes32 indexed meId, int256 newWeight);
    event Cancelled(uint256 refundedTickets);
    event BlindBoxRevealed();

    constructor(
        address _organizer,
        uint256 _totalTickets,
        uint256 _ticketPrice,
        uint256 _blindBoxPrice,
        bytes32 _publishedSeed,
        OrganizerOptions memory _options,
        address _registry
    ) ERC721("ME Ticket", "METICKET") Ownable(_organizer) ERC2771Context(IMeTicketRegistry(_registry).forwarder()) {
        registry = IMeTicketRegistry(_registry);
        scopeId = keccak256(abi.encodePacked("me-ticket:organizer:", _organizer));
        require(_totalTickets > 0, "no tickets");
        require(_blindBoxPrice < _ticketPrice, "blind price");
        organizer = _organizer;
        totalTickets = _totalTickets;
        blindBoxCount = (_totalTickets * BLIND_BOX_BPS) / 10_000;
        generalTickets = _totalTickets - blindBoxCount;
        ticketPrice = _ticketPrice;
        blindBoxPrice = _blindBoxPrice;
        publishedSeed = _publishedSeed;
        options = _options;
        registrationDeadline = block.timestamp + REGISTRATION_WINDOW;
    }

    // ---- Bundles ----
    /// @notice MEC add-on for a bundle id (0 = ticket only, no add-on).
    function bundleAddon(uint8 bundle) public pure returns (uint256) {
        if (bundle == BUNDLE_NONE) return 0;
        if (bundle == BUNDLE_TRANSPORT) return BUNDLE_TRANSPORT_ADDON;
        if (bundle == BUNDLE_LODGING) return BUNDLE_LODGING_ADDON;
        if (bundle == BUNDLE_TRANSPORT_LODGING) return BUNDLE_TRANSPORT_ADDON + BUNDLE_LODGING_ADDON;
        if (bundle == BUNDLE_FULL) return BUNDLE_FULL_ADDON;
        revert("unknown bundle");
    }

    /// @notice Bundle chosen by an ME ID at registration (0 = ticket only).
    function bundleOf(bytes32 meId) external view returns (uint8) {
        return registrants[meId].bundle;
    }

    /// @notice Total claim price for an ME ID in MEC: ticket (or cheaper
    /// blind-box) face value + bundle add-on. Same for every member of a
    /// group — a group chooses one bundle together.
    function priceFor(bytes32 meId) public view returns (uint256) {
        uint256 base = isBlindBoxWinner(meId) ? blindBoxPrice : ticketPrice;
        return base + bundleAddon(registrants[meId].bundle);
    }

    // ---- Registration ----
    // All eight entry points share one path (_register). The commitment
    // variants accept a hash that is not stored: when the organizer turned
    // commitmentDraw on, the plain entry points are refused.
    function register(bytes32 meId) external {
        _register(_one(meId), BUNDLE_NONE, false, false);
    }

    /// @notice Register with a bundle (only when the organizer enabled
    /// the ticketBundle selector before the event).
    function registerWithBundle(bytes32 meId, uint8 bundle) external {
        _register(_one(meId), bundle, false, false);
    }

    function registerWithCommitment(bytes32 meId, bytes32) external {
        _register(_one(meId), BUNDLE_NONE, true, false);
    }

    function registerWithCommitmentAndBundle(bytes32 meId, bytes32, uint8 bundle) external {
        _register(_one(meId), bundle, true, false);
    }

    /// @notice Group registration, 2-4 people, same pool, drawn together.
    /// The group chooses ONE bundle together at registration.
    function registerGroup(bytes32[] calldata meIds) external {
        _register(meIds, BUNDLE_NONE, false, true);
    }

    /// @notice Group registration with a bundle shared by the whole group.
    function registerGroupWithBundle(bytes32[] calldata meIds, uint8 bundle) external {
        _register(meIds, bundle, false, true);
    }

    function registerGroupWithCommitment(bytes32[] calldata meIds, bytes32) external {
        _register(meIds, BUNDLE_NONE, true, true);
    }

    function registerGroupWithCommitmentAndBundle(bytes32[] calldata meIds, bytes32, uint8 bundle) external {
        _register(meIds, bundle, true, true);
    }

    function _one(bytes32 meId) private pure returns (bytes32[] memory ids) {
        ids = new bytes32[](1);
        ids[0] = meId;
    }

    /// @dev group = false: one individual (own group); true: 2-4 IDs drawn together.
    function _register(bytes32[] memory meIds, uint8 bundle, bool commit, bool group) internal {
        require(commit || !options.commitmentDraw, "commitment required");
        uint256 n = meIds.length;
        uint256 groupId = 0;
        if (group) {
            require(n >= 2 && n <= 4, "group size 2-4");
            groupId = nextGroupId++;
            groupIds.push(groupId);
        }
        for (uint256 i = 0; i < n; i++) _registerOne(meIds[i], _msgSender(), groupId, bundle);
    }

    function _registerOne(bytes32 meId, address wallet, uint256 groupId, uint8 bundle) internal {
        require(block.timestamp <= registrationDeadline, "registration closed");
        require(!drawn, "draw already run");
        require(!cancelled, "event cancelled");
        require(meId != bytes32(0), "ME ID required");
        require(!registrants[meId].exists, "duplicate ME ID");
        require(bundle <= BUNDLE_FULL, "unknown bundle");
        if (bundle != BUNDLE_NONE) {
            require(options.ticketBundle, "bundles not enabled");
        }
        uint256 gid = groupId;
        if (gid == 0) {
            gid = nextGroupId++;
            groupIds.push(gid);
        }
        registrants[meId] = Registrant({
            meId: meId,
            wallet: wallet,
            groupId: gid,
            bundle: bundle,
            isWinner: false,
            waitlistPosition: 0,
            claimed: false,
            checkedIn: false,
            noShow: false,
            dropped: false,
            exists: true
        });
        registrantIds.push(meId);
        groupMembers[gid].push(meId);
        registry.init(scopeId, meId);
        emit Registered(meId, wallet, gid);
        if (bundle != BUNDLE_NONE) emit BundleChosen(meId, bundle);
    }

    // ---- Weighting ----
    /// @notice On-chain weight of an ME ID in this event's current scope,
    /// in basis points (10000 = base).
    function weightOf(bytes32 meId) public view returns (int256) {
        return registry.weightOf(scopeId, meId);
    }

    function _setWeight(bytes32 meId, int256 w) internal {
        registry.setWeight(scopeId, meId, w);
    }

    /// @notice The organizer chooses the reward group: organizer-wide
    /// (default), a series, this event only, or the global pool.
    function setScope(bytes32 next, string calldata label) external onlyOwner {
        scopeId = next;
        scopeLabel = label;
    }

    /// @notice Priority is only a probability tweak in the same pool, with cap.
    function applyPriorityTweak(bytes32 meId, int256 deltaBps) external onlyOwner {
        require(registrants[meId].exists, "unknown ME ID");
        int256 next = weightOf(meId) + deltaBps;
        if (next > int256(WEIGHT_CAP_BPS)) next = int256(WEIGHT_CAP_BPS);
        _setWeight(meId, next);
    }

    /// @notice Anyone can recompute the draw randomness from the published seed.
    function computeRandomness(bytes32 blockHash) public view returns (bytes32) {
        return keccak256(abi.encodePacked(publishedSeed, blockHash));
    }

    // ---- Draw: single draw by default ----
    function drawWinners() external onlyOwner {
        require(!cancelled, "event cancelled");
        require(registrantIds.length > 0, "no registrants");
        if (!options.multiRoundDraw) {
            require(!drawn, "single draw only");
        }
        bytes32 prevBlockHash = blockhash(block.number - 1);
        drawRandomness = computeRandomness(prevBlockHash);
        drawRounds++;
        drawn = true;
        claimDeadline = block.timestamp + CLAIM_WINDOW;

        // Guarantee option: ME IDs already at the weight cap auto-win first.
        uint256 remaining = totalTickets;
        bool[] memory groupWon = new bool[](groupIds.length);
        if (options.guarantee) {
            for (uint256 g = 0; g < groupIds.length && remaining > 0; g++) {
                bytes32[] storage members = groupMembers[groupIds[g]];
                bool allCapped = members.length > 0;
                for (uint256 i = 0; i < members.length; i++) {
                    if (weightOf(members[i]) < int256(WEIGHT_CAP_BPS)) allCapped = false;
                }
                if (allCapped && members.length <= remaining) {
                    _markWinners(groupIds[g]);
                    groupWon[g] = true;
                    remaining -= members.length;
                }
            }
        }

        // Weighted order of groups from the published seed + on-chain
        // weights (read BEFORE any weight changes below), then stored.
        // ids = all registrants, groups concatenated in group-index order,
        // so ws[k] lines up with a walk over groups. One batched read.
        uint256[] memory sizes = new uint256[](groupIds.length);
        bytes32[] memory ids = new bytes32[](registrantIds.length);
        {
            uint256 c = 0;
            for (uint256 g = 0; g < sizes.length; g++) {
                bytes32[] storage members = groupMembers[groupIds[g]];
                sizes[g] = members.length;
                for (uint256 i = 0; i < members.length; i++) ids[c++] = members[i];
            }
        }
        int256[] memory ws = registry.weightsOf(scopeId, ids);
        // Weighted lottery order, computed by the shared registry's pure
        // rule (same rule for every event; see MeTicketRegistry).
        uint256[] memory order = registry.weightedOrder(sizes, ws, drawRandomness);
        delete drawOrder;
        for (uint256 o = 0; o < order.length; o++) drawOrder.push(uint32(order[o]));

        if (options.split8020) {
            // 80% of tickets from the higher-weight pool, 20% from the rest.
            uint256 capA = (remaining * 80) / 100;
            uint256 capB = remaining - capA;
            remaining = _selectFrom(order, groupWon, capA, remaining, true);
            remaining = _selectFrom(order, groupWon, capB, remaining, false);
            remaining = _selectFrom(order, groupWon, remaining, remaining, true);
            remaining = _selectFrom(order, groupWon, remaining, remaining, false);
        } else {
            remaining = _selectFrom(order, groupWon, remaining, remaining, true);
            remaining = _selectFrom(order, groupWon, remaining, remaining, false);
        }

        // Everyone not selected becomes waitlist, in weighted draw order
        // (derived on demand from drawOrder). Here we only apply the miss
        // tweak (+2%, capped), batched into one registry write.
        uint256 n = registrantIds.length;
        bytes32[] memory missIds = new bytes32[](n);
        int256[] memory missW = new int256[](n);
        uint256 waitlistCount = 0;
        uint256 k = 0;
        for (uint256 g = 0; g < groupIds.length; g++) {
            bytes32[] storage members = groupMembers[groupIds[g]];
            if (!groupWon[g]) {
                for (uint256 i = 0; i < members.length; i++) {
                    // Miss: small probability tweak +1~3% (implemented +2%).
                    int256 w = ws[k + i] + int256(MISS_TWEAK_BPS);
                    if (w > int256(WEIGHT_CAP_BPS)) w = int256(WEIGHT_CAP_BPS);
                    missIds[waitlistCount] = members[i];
                    missW[waitlistCount] = w;
                    waitlistCount++;
                }
            }
            k += members.length;
        }
        assembly {
            mstore(missIds, waitlistCount)
            mstore(missW, waitlistCount)
        }
        registry.setWeights(scopeId, missIds, missW);

        // Blind-box: the last blindBoxCount winners pay the cheaper price.
        // Fixed at draw time (see blindBoxOf note above).
        uint256 blindStart = winnerIds.length > blindBoxCount
            ? winnerIds.length - blindBoxCount
            : 0;
        for (uint256 i = blindStart; i < winnerIds.length; i++) {
            blindBoxOf[winnerIds[i]] = true;
        }
        emit Drawn(drawRandomness, winnerIds.length, waitlistCount);
    }

    function _selectFrom(
        uint256[] memory order,
        bool[] memory groupWon,
        uint256 cap,
        uint256 remaining,
        bool highPool
    ) internal returns (uint256) {
        if (cap == 0 || remaining == 0) return remaining;
        for (uint256 o = 0; o < order.length && cap > 0 && remaining > 0; o++) {
            uint256 g = order[o];
            if (groupWon[g]) continue;
            bytes32[] storage members = groupMembers[groupIds[g]];
            bool high = false;
            for (uint256 i = 0; i < members.length; i++) {
                if (weightOf(members[i]) > int256(BASE_WEIGHT_BPS)) high = true;
            }
            if (options.split8020 && high != highPool) continue;
            if (members.length > cap || members.length > remaining) continue;
            _markWinners(groupIds[g]);
            groupWon[g] = true;
            cap -= members.length;
            remaining -= members.length;
        }
        return remaining;
    }

    function _markWinners(uint256 groupId) internal {
        bytes32[] storage members = groupMembers[groupId];
        for (uint256 i = 0; i < members.length; i++) {
            bytes32 meId = members[i];
            registrants[meId].isWinner = true;
            winnerIds.push(meId);
            // Win resets weight to base (skip the write when already base).
            if (weightOf(meId) != int256(BASE_WEIGHT_BPS)) _setWeight(meId, int256(BASE_WEIGHT_BPS));
        }
    }

    /// @notice The stored weighted draw order (group indices, registration order).
    function getDrawOrder() external view returns (uint32[] memory) {
        return drawOrder;
    }

    function isWinner(bytes32 meId) external view returns (bool) {
        return registrants[meId].isWinner;
    }

    function getWinners() external view returns (bytes32[] memory) {
        return winnerIds;
    }

    /// @notice Waitlist, derived from the shuffled group order minus the
    /// winner set (see the gas note above). Empty before the draw.
    /// Promoted people leave the waitlist by becoming winners, so the
    /// first entry is always the next person to promote.
    function getWaitlist() external view returns (bytes32[] memory) {
        if (!drawn) return new bytes32[](0);
        // Two passes: count first (a transferred ticket removes its
        // holder from the waitlist), then fill an exact-size array.
        uint256 count = 0;
        uint32[] storage order = drawOrder;
        for (uint256 o = 0; o < order.length; o++) {
            bytes32[] storage members = groupMembers[groupIds[order[o]]];
            for (uint256 i = 0; i < members.length; i++) {
                if (_onWaitlist(members[i])) count++;
            }
        }
        bytes32[] memory list = new bytes32[](count);
        uint256 idx = 0;
        for (uint256 o = 0; o < order.length; o++) {
            bytes32[] storage members = groupMembers[groupIds[order[o]]];
            for (uint256 i = 0; i < members.length; i++) {
                if (_onWaitlist(members[i])) {
                    list[idx] = members[i];
                    idx++;
                }
            }
        }
        return list;
    }

    /// @notice True if an ME ID is currently on the waitlist: registered,
    /// not a winner, not dropped, and not already holding a ticket
    /// (e.g. received one by transfer).
    function _onWaitlist(bytes32 meId) internal view returns (bool) {
        return registrants[meId].exists &&
            !registrants[meId].isWinner &&
            !registrants[meId].dropped &&
            !holdsTicket[meId];
    }

    /// @notice 1-based waitlist position of an ME ID (0 = not waitlisted).
    /// Use this instead of the legacy `waitlistPosition` struct field,
    /// which is no longer written (see the gas note above).
    function waitlistPositionOf(bytes32 meId) external view returns (uint256) {
        if (!drawn || !_onWaitlist(meId)) return 0;
        uint256 pos = 0;
        uint32[] storage order = drawOrder;
        for (uint256 o = 0; o < order.length; o++) {
            bytes32[] storage members = groupMembers[groupIds[order[o]]];
            for (uint256 i = 0; i < members.length; i++) {
                if (!_onWaitlist(members[i])) continue;
                pos++;
                if (members[i] == meId) return pos;
            }
        }
        return 0;
    }

    /// @notice First person on the derived waitlist (bytes32(0) if none).
    function _firstWaitlisted() internal view returns (bytes32) {
        uint32[] storage order = drawOrder;
        for (uint256 o = 0; o < order.length; o++) {
            bytes32[] storage members = groupMembers[groupIds[order[o]]];
            for (uint256 i = 0; i < members.length; i++) {
                if (_onWaitlist(members[i])) return members[i];
            }
        }
        return bytes32(0);
    }

    /// @notice One person, one ticket: does this ME ID already hold a ticket?
    function _holdsTicket(bytes32 meId) internal view returns (bool) {
        return holdsTicket[meId];
    }

    function isBlindBoxWinner(bytes32 meId) public view returns (bool) {
        if (!registrants[meId].isWinner) return false;
        return blindBoxOf[meId];
    }

    // ---- Claim: pays in MEC, lazy mint, 24h window ----
    function claimTicket(bytes32 meId) external payable nonReentrant {
        require(drawn, "draw not run");
        require(!cancelled, "event cancelled");
        require(registrants[meId].exists, "unknown ME ID");
        require(registrants[meId].isWinner, "not a winner");
        require(!registrants[meId].claimed, "already claimed");
        require(!holdsTicket[meId], "already holds a ticket");
        require(block.timestamp <= claimDeadline, "claim window expired");
        require(registrants[meId].wallet == _msgSender(), "wallet does not match ME ID");
        bool blindBox = isBlindBoxWinner(meId);
        // Claim price = ticket (or cheaper blind-box) face value + bundle
        // add-on, in MEC. Return / cancellation refund tokenPricePaid,
        // so the full bundle amount is refunded automatically.
        uint256 price = priceFor(meId);
        require(msg.value == price, "pay exact face value in MEC");
        registrants[meId].claimed = true;
        holdsTicket[meId] = true;
        uint256 tokenId = nextTokenId++;
        _mint(_msgSender(), tokenId);
        tokenMeId[tokenId] = meId;
        tokenPricePaid[tokenId] = price;
        tokenBundle[tokenId] = registrants[meId].bundle;
        tokenIsBlindBox[tokenId] = blindBox;
        mintedTokenIds.push(tokenId);
        if (blindBox) {
            blindBoxClaimed++;
            _setTokenURI(tokenId, BLIND_BOX_HIDDEN_URI);
        } else {
            generalClaimed++;
            _setTokenURI(tokenId, _ticketURI(tokenId, false));
        }
        emit Claimed(meId, tokenId, price);
    }

    /// @notice Expired claim goes to the next waitlist person automatically.
    function expireClaim(bytes32 meId) external {
        require(drawn, "draw not run");
        require(registrants[meId].isWinner, "not a winner");
        require(!registrants[meId].claimed, "already claimed");
        require(block.timestamp > claimDeadline, "claim window still open");
        bool seatBlind = blindBoxOf[meId];
        registrants[meId].isWinner = false;
        registrants[meId].dropped = true;
        droppedCount++;
        _removeWinner(meId);
        bytes32 promoted = _promoteNext();
        // The promoted winner inherits the vacated seat's blind-box status.
        if (promoted != bytes32(0)) blindBoxOf[promoted] = seatBlind;
        emit ClaimExpired(meId, promoted);
    }

    function _removeWinner(bytes32 meId) internal {
        for (uint256 i = 0; i < winnerIds.length; i++) {
            if (winnerIds[i] == meId) {
                winnerIds[i] = winnerIds[winnerIds.length - 1];
                winnerIds.pop();
                break;
            }
        }
    }

    function _promoteNext() internal returns (bytes32) {
        bytes32 next = _firstWaitlisted();
        if (next == bytes32(0)) return bytes32(0);
        registrants[next].isWinner = true;
        // Promotion is a win: reset weight to base, like _markWinners.
        // (Without this, a promoted person kept the +2% miss tweak.)
        _setWeight(next, int256(BASE_WEIGHT_BPS));
        winnerIds.push(next);
        claimDeadline = block.timestamp + CLAIM_WINDOW;
        return next;
    }

    // ---- Transfer: bound to ME ID, face value, once only ----
    // Buyer-initiated (fixed 2026-12-03): the BUYER calls and pays the
    // face value in MEC; the contract splits it — 5% royalty to the
    // organizer, 95% to the seller — and moves the ticket to the buyer.
    // The previous version had the SELLER call and front msg.value, so
    // the buyer got the ticket free on-chain and the seller paid the
    // royalty — backwards. (Anyone may buy at face value; that is the
    // anti-scalping point. The seller cannot refuse a face-value sale,
    // and a ticket can only change hands this way once.)
    function transferTicket(uint256 tokenId, address to, bytes32 toMeId) external payable nonReentrant {
        require(!cancelled, "event cancelled");
        address seller = ownerOf(tokenId);
        require(tokenTransferCount[tokenId] == 0, "transfer limited to once");
        require(seller != _msgSender(), "seller cannot buy own ticket");
        require(registrants[toMeId].exists, "recipient ME ID not registered");
        require(!_holdsTicket(toMeId), "one person one ticket");
        require(_msgSender() == to, "buyer must be the recipient");
        uint256 price = tokenPricePaid[tokenId];
        require(msg.value == price, "pay face value in MEC");
        uint256 royalty = (price * ROYALTY_BPS) / 10_000;
        // Royalty in MEC auto-split to the organizer.
        (bool okRoyalty, ) = payable(organizer).call{value: royalty}("");
        require(okRoyalty, "royalty transfer failed");
        (bool okSeller, ) = payable(seller).call{value: price - royalty}("");
        require(okSeller, "seller payment failed");
        ruleTransfer = true;
        _transfer(seller, to, tokenId);
        ruleTransfer = false;
        holdsTicket[tokenMeId[tokenId]] = false;
        holdsTicket[toMeId] = true;
        tokenMeId[tokenId] = toMeId;
        tokenTransferCount[tokenId] = 1;
        tokenTransferredAt[tokenId] = block.timestamp;
        emit Transferred(tokenId, seller, to, royalty);
    }

    /// @notice Return to the official pool at face value; waitlist #1 is promoted.
    function returnTicket(uint256 tokenId) external nonReentrant {
        require(ownerOf(tokenId) == _msgSender(), "not the ticket holder");
        require(block.timestamp >= tokenTransferredAt[tokenId] + TRANSFER_COOLDOWN, "transfer cooldown");
        bytes32 meId = tokenMeId[tokenId];
        uint256 price = tokenPricePaid[tokenId];
        tokenRefunded[tokenId] = true;
        holdsTicket[meId] = false;
        bool seatBlind = blindBoxOf[meId];
        _burn(tokenId);
        (bool ok, ) = payable(_msgSender()).call{value: price}("");
        require(ok, "refund failed");
        registrants[meId].claimed = false;
        registrants[meId].isWinner = false;
        registrants[meId].dropped = true;
        droppedCount++;
        _removeWinner(meId);
        bytes32 promoted = _promoteNext();
        // The promoted winner inherits the vacated seat's blind-box status.
        if (promoted != bytes32(0)) blindBoxOf[promoted] = seatBlind;
        emit Returned(tokenId, promoted);
    }

    // ---- Check-in at the door: staff verify the holder, ticket becomes a collectible ----
    // Door staff (or the organizer) compare the holder's ME Pass with the
    // ME ID bound to the ticket, then check in. Attendance is written to
    // the shared registry (+1%, capped), so showing up counts next time.
    function checkIn(uint256 tokenId, bytes32 meId) external {
        require(!cancelled, "event cancelled");
        require(msg.sender == owner() || registry.isStaff(address(this), msg.sender), "staff only");
        require(tokenMeId[tokenId] == meId, "ticket ME ID does not match");
        require(!registrants[meId].checkedIn, "already checked in");
        registrants[meId].checkedIn = true;
        registry.attended(scopeId, meId);
        _setTokenURI(tokenId, _ticketURI(tokenId, true));
        emit CheckedIn(tokenId, meId);
    }

    /// @notice Token URI carries the bundle: dynamic/collectible prefix +
    /// token id + "/bundle-N" (absent for ticket-only). Check-in flips to
    /// the collectible edition while keeping the bundle on the ticket.
    function _ticketURI(uint256 tokenId, bool collectible) internal view returns (string memory) {
        string memory prefix = collectible ? COLLECTIBLE_URI_PREFIX : DYNAMIC_URI_PREFIX;
        uint8 b = tokenBundle[tokenId];
        if (b == 0) return string.concat(prefix, Strings.toString(tokenId));
        return string.concat(prefix, Strings.toString(tokenId), "/bundle-", Strings.toString(b));
    }

    // ---- No-shows: weight reduced, no floor ----
    function settleNoShows() external onlyOwner {
        for (uint256 i = 0; i < mintedTokenIds.length; i++) {
            uint256 tid = mintedTokenIds[i];
            if (tokenRefunded[tid]) continue;
            bytes32 meId = tokenMeId[tid];
            if (registrants[meId].claimed && !registrants[meId].checkedIn && !registrants[meId].noShow) {
                registrants[meId].noShow = true;
                int256 w = weightOf(meId) - int256(NO_SHOW_DEDUCT_BPS); // no floor
                _setWeight(meId, w);
                emit NoShowSettled(meId, w);
            }
        }
    }

    // ---- Blind-box reveal: only after all general tickets sold out ----
    function revealBlindBox() external onlyOwner {
        require(generalClaimed >= generalTickets, "general tickets not sold out");
        require(!blindBoxRevealed, "already revealed");
        blindBoxRevealed = true;
        for (uint256 i = 0; i < mintedTokenIds.length; i++) {
            uint256 tid = mintedTokenIds[i];
            if (tokenIsBlindBox[tid] && !tokenRefunded[tid]) {
                _setTokenURI(tid, _ticketURI(tid, false));
            }
        }
        emit BlindBoxRevealed();
    }

    // ---- Cancellation / postponement: automatic MEC face-value refund ----
    function cancelEvent() external onlyOwner nonReentrant {
        require(!cancelled, "already cancelled");
        cancelled = true;
        uint256 refunded = 0;
        for (uint256 i = 0; i < mintedTokenIds.length; i++) {
            uint256 tid = mintedTokenIds[i];
            if (tokenRefunded[tid]) continue;
            address holder = ownerOf(tid);
            uint256 price = tokenPricePaid[tid];
            tokenRefunded[tid] = true;
            (bool ok, ) = payable(holder).call{value: price}("");
            require(ok, "refund failed");
            refunded++;
        }
        emit Cancelled(refunded);
    }

    /// @notice Organizer withdraws remaining contract balance (claim payments).
    function withdrawOrganizer() external onlyOwner nonReentrant {
        uint256 balance = address(this).balance;
        require(balance > 0, "nothing to withdraw");
        (bool ok, ) = payable(organizer).call{value: balance}("");
        require(ok, "withdraw failed");
    }

    // ---- Views ----
    function registrantCount() external view returns (uint256) {
        return registrantIds.length;
    }

    function mintedCount() external view returns (uint256) {
        return mintedTokenIds.length;
    }


    // ---- Transfer lock ----
    // Tickets move only by mint, burn, or transferTicket (face value, once,
    // 5% royalty). The plain ERC-721 transferFrom / safeTransferFrom would
    // let a holder hand a ticket over off-platform and skip every rule.
    bool private ruleTransfer;

    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = _ownerOf(tokenId);
        require(from == address(0) || to == address(0) || ruleTransfer, "tickets move only via transferTicket");
        return super._update(to, tokenId, auth);
    }

    /// @dev Organizer actions are never relayed: the owner must sign itself.
    function _checkOwner() internal view override {
        if (owner() != msg.sender) revert OwnableUnauthorizedAccount(msg.sender);
    }

    function _msgSender() internal view override(Context, ERC2771Context) returns (address) {
        return ERC2771Context._msgSender();
    }

    function _msgData() internal view override(Context, ERC2771Context) returns (bytes calldata) {
        return ERC2771Context._msgData();
    }

    function _contextSuffixLength() internal view override(Context, ERC2771Context) returns (uint256) {
        return ERC2771Context._contextSuffixLength();
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721URIStorage)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
