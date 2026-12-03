// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Weight store shared by every ME Ticket event.
interface IMeTicketRegistry {
    function forwarder() external view returns (address);
    function weightOf(bytes32 meId) external view returns (int256);
    function weightsOf(bytes32[] calldata meIds) external view returns (int256[] memory);
    function init(bytes32 meId) external;
    function setWeight(bytes32 meId, int256 weightBps) external;
    function setWeights(bytes32[] calldata meIds, int256[] calldata weightBps) external;
    function attended(bytes32 meId) external;
    function isStaff(address eventContract, address account) external view returns (bool);
    function weightedOrder(uint256[] calldata sizes, int256[] calldata ws, bytes32 drawRandomness)
        external
        pure
        returns (uint256[] memory);
}

/// @title ME Ticket — cross-event weight registry
/// @notice One registry, deployed once, holds every ME ID's lottery weight
/// (basis points, 10000 = base). Each event contract (TicketNFT) reads it
/// at draw time and writes the locked-rule changes back (miss +2% capped,
/// win resets to base, no-show -5% with no floor), so the tweaks carry
/// over to the NEXT event instead of dying with one event's contract.
/// Only event contracts the owner authorised can write. Anyone can read
/// the current weight, and every change is logged in WeightChanged, so
/// the weights a draw used are publicly checkable.
contract MeTicketRegistry is IMeTicketRegistry, Ownable {
    int256 public constant BASE_WEIGHT_BPS = 10_000;
    int256 public constant ATTEND_BONUS_BPS = 100; // +1% per attended event
    int256 public constant WEIGHT_CAP_BPS = 15_000;
    uint256 private constant BASE = 10_000;

    struct Weight {
        int128 bps;
        bool set; // false = never registered anywhere -> reads as base
    }
    mapping(bytes32 => Weight) private weightOfId;
    mapping(address => bool) public isEvent;
    /// @notice Trusted ERC-2771 forwarder (MeRelay). Read by each event
    /// contract once, at deployment; changing it affects later events only.
    address public forwarder;
    /// @notice Door staff per event, managed by that event's organizer.
    mapping(address => mapping(address => bool)) public isStaff;

    event ForwarderSet(address forwarder);
    event StaffSet(address indexed eventContract, address indexed staff, bool allowed);
    event EventAuthorized(address indexed eventContract, bool allowed);
    event WeightChanged(bytes32 indexed meId, int256 weightBps, address indexed eventContract);

    constructor(address _owner) Ownable(_owner) {}

    modifier onlyEvent() {
        require(isEvent[msg.sender], "not an authorised event");
        _;
    }

    function setEvent(address eventContract, bool allowed) external onlyOwner {
        isEvent[eventContract] = allowed;
        emit EventAuthorized(eventContract, allowed);
    }

    function setForwarder(address f) external onlyOwner {
        forwarder = f;
        emit ForwarderSet(f);
    }

    /// @notice The event's organizer (its Ownable owner) appoints door
    /// staff who may check tickets in. Staff never touch money or the draw.
    function setStaff(address eventContract, address staff, bool allowed) external {
        require(isEvent[eventContract], "not an authorised event");
        require(Ownable(eventContract).owner() == msg.sender, "only the event organizer");
        isStaff[eventContract][staff] = allowed;
        emit StaffSet(eventContract, staff, allowed);
    }

    /// @notice Attendance (check-in) record: +1%, capped like every bonus.
    function attended(bytes32 meId) external onlyEvent {
        int256 w = weightOf(meId) + ATTEND_BONUS_BPS;
        if (w > WEIGHT_CAP_BPS) w = WEIGHT_CAP_BPS;
        setWeight(meId, w);
    }

    function weightOf(bytes32 meId) public view returns (int256) {
        Weight memory w = weightOfId[meId];
        return w.set ? int256(w.bps) : BASE_WEIGHT_BPS;
    }

    function weightsOf(bytes32[] calldata meIds) external view returns (int256[] memory out) {
        out = new int256[](meIds.length);
        for (uint256 i = 0; i < meIds.length; i++) out[i] = weightOf(meIds[i]);
    }

    /// @notice Called at registration: first-time ME IDs get their slot
    /// written now (paid by the registrant), so the draw only updates
    /// existing slots and stays cheap at 1,000 registrants.
    function init(bytes32 meId) external onlyEvent {
        if (!weightOfId[meId].set) weightOfId[meId] = Weight(int128(BASE_WEIGHT_BPS), true);
    }

    function setWeight(bytes32 meId, int256 weightBps) public onlyEvent {
        weightOfId[meId] = Weight(int128(weightBps), true);
        emit WeightChanged(meId, weightBps, msg.sender);
    }

    function setWeights(bytes32[] calldata meIds, int256[] calldata weightBps) external onlyEvent {
        require(meIds.length == weightBps.length, "length mismatch");
        for (uint256 i = 0; i < meIds.length; i++) {
            weightOfId[meIds[i]] = Weight(int128(weightBps[i]), true);
            emit WeightChanged(meIds[i], weightBps[i], msg.sender);
        }
    }

    /// @notice Weighted lottery order (the draw rule, shared by all events).
    /// sizes[g] = member count of group g (registration order); ws = the
    /// weights of all registrants, groups concatenated in that order.
    /// Each group gets key = r * 10000 / avg, where r = uint128 slice of
    /// keccak256(drawRandomness, g) and avg = the group's average weight
    /// (members below 1 bps count as 1: no-show deductions have no floor).
    /// Smaller key draws earlier, so a higher weight moves a group
    /// forward without any guarantee. Ties break by group index.
    /// Recomputable off-chain (verification/verify-draw.js).
    function weightedOrder(uint256[] calldata sizes, int256[] calldata ws, bytes32 drawRandomness)
        external
        pure
        returns (uint256[] memory order)
    {
        uint256 n = sizes.length;
        uint256[] memory keyed = new uint256[](n);
        uint256 k = 0;
        for (uint256 g = 0; g < n; g++) {
            uint256 len = sizes[g];
            uint256 sum = 0;
            for (uint256 i = 0; i < len; i++) {
                int256 w = ws[k + i];
                sum += w < 1 ? 1 : uint256(w);
            }
            k += len;
            uint256 avg = len == 0 ? 1 : sum / len;
            if (avg == 0) avg = 1;
            uint256 r = uint256(keccak256(abi.encodePacked(drawRandomness, g))) >> 128;
            keyed[g] = (((r * BASE) / avg) << 32) | g;
        }
        if (n > 1) _sort(keyed, 0, int256(n) - 1);
        order = new uint256[](n);
        for (uint256 i = 0; i < n; i++) order[i] = keyed[i] & 0xffffffff;
    }

    function _sort(uint256[] memory a, int256 lo, int256 hi) private pure {
        while (lo < hi) {
            uint256 p = a[uint256(lo + (hi - lo) / 2)];
            int256 i = lo;
            int256 j = hi;
            while (i <= j) {
                while (a[uint256(i)] < p) i++;
                while (a[uint256(j)] > p) j--;
                if (i <= j) {
                    (a[uint256(i)], a[uint256(j)]) = (a[uint256(j)], a[uint256(i)]);
                    i++;
                    j--;
                }
            }
            // Recurse into the smaller side, loop on the larger one.
            if (j - lo < hi - i) {
                _sort(a, lo, j);
                lo = i;
            } else {
                _sort(a, i, hi);
                hi = j;
            }
        }
    }
}
