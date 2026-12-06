// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/metatx/ERC2771Context.sol";
import "./MeTicketRegistry.sol";

interface ISeatTicket {
    function owner() external view returns (address);
    function ownerOf(uint256 tokenId) external view returns (address);
    function tokenIsBlindBox(uint256 tokenId) external view returns (bool);
    function tokenRefunded(uint256 tokenId) external view returns (bool);
    function drawn() external view returns (bool);
    function cancelled() external view returns (bool);
    function drawRandomness() external view returns (bytes32);
    function drawnAt() external view returns (uint64);
    function totalTickets() external view returns (uint256);
    function rankOf(bytes32 meId) external view returns (uint32);
    function tokenMeId(uint256 tokenId) external view returns (bytes32);
}

/// @title ME Ticket seat map — pick-your-seat for one TicketNFT event.
/// @notice Kept outside TicketNFT (which is at the EIP-170 size limit).
/// A winner who holds a general ticket picks one free seat and pays the
/// zone's surcharge on top of the face value already paid. Seats are
/// unique on-chain. Blind-box tickets are given random free seats by the
/// organizer, derived from the event's public draw randomness.
contract SeatMap is ERC2771Context, ReentrancyGuard {
    struct Zone {
        string name;
        uint256 surcharge; // MEC on top of the ticket's face value
        uint16 rows;
        uint16 cols;
    }

    ISeatTicket public immutable ticket;
    Zone[] private zones;
    bool public settled;

    mapping(uint256 => uint256) public seatToken; // seat key => tokenId + 1
    mapping(uint256 => uint256) public tokenSeat; // tokenId => seat key + 1
    mapping(uint256 => address) public payer; // tokenId => who paid the surcharge
    mapping(uint256 => uint256) public paid; // tokenId => surcharge paid

    // ---- Seating mode (organizer, before the draw) ----
    // 0 = first come (A), 1 = batches by draw rank (B), 2 = auto by rank (C).
    uint8 public mode;
    uint16 public batchSize;
    uint32 public batchSeconds;
    uint64 public seatDeadline; // 0 = none; after it, no picks and blind seats may be assigned
    mapping(uint256 => uint256) public tokenZone; // mode C: tokenId => zone + 1
    mapping(uint256 => uint256) public zoneWant; // mode C: zone => tickets waiting for a seat
    uint256 public autoPending; // mode C: tickets with a zone but no seat yet

    event SeatMapSet(uint256 zones, uint256 seats);
    event SeatPicked(uint256 indexed tokenId, uint256 zone, uint256 row, uint256 col, uint256 surcharge);
    event SeatReleased(uint256 indexed tokenId, uint256 refund);
    event SeatModeSet(uint8 mode, uint16 batchSize, uint32 batchSeconds, uint64 seatDeadline);
    event ZonePicked(uint256 indexed tokenId, uint256 zone, uint256 surcharge);

    constructor(address _ticket, address _registry) ERC2771Context(IMeTicketRegistry(_registry).forwarder()) {
        ticket = ISeatTicket(_ticket);
    }

    /// @dev Organizer actions are never relayed.
    modifier onlyOrganizer() {
        require(msg.sender == ticket.owner(), "organizer only");
        _;
    }

    function seatKey(uint256 zone, uint256 row, uint256 col) public pure returns (uint256) {
        return (zone << 32) | (row << 16) | col;
    }

    /// @notice Define zones before the draw. Replaces any earlier map.
    function setSeatMap(string[] calldata names, uint256[] calldata surcharges, uint16[] calldata rows, uint16[] calldata cols)
        external onlyOrganizer
    {
        require(!ticket.drawn(), "draw already run");
        uint256 n = names.length;
        require(n > 0 && n <= 16 && surcharges.length == n && rows.length == n && cols.length == n, "bad zones");
        delete zones;
        uint256 seats;
        for (uint256 i = 0; i < n; i++) {
            require(rows[i] > 0 && cols[i] > 0 && rows[i] <= 100 && cols[i] <= 100, "bad zone size");
            zones.push(Zone(names[i], surcharges[i], rows[i], cols[i]));
            seats += uint256(rows[i]) * cols[i];
        }
        emit SeatMapSet(n, seats);
    }

    function setSeatMode(uint8 _mode, uint16 _batchSize, uint32 _batchSeconds, uint64 _seatDeadline) external onlyOrganizer {
        require(!ticket.drawn(), "draw already run");
        require(_mode <= 2, "bad mode");
        if (_mode == 1) require(_batchSize > 0 && _batchSeconds >= 600, "bad batch");
        mode = _mode;
        batchSize = _batchSize;
        batchSeconds = _batchSeconds;
        seatDeadline = _seatDeadline;
        emit SeatModeSet(_mode, _batchSize, _batchSeconds, _seatDeadline);
    }

    /// @notice When this ticket may start picking (mode B); draw time otherwise.
    /// A holder without a rank (bought by transfer) goes in the last batch.
    function batchStart(uint256 tokenId) public view returns (uint256) {
        uint256 start = ticket.drawnAt();
        if (mode != 1) return start;
        uint256 rank = ticket.rankOf(ticket.tokenMeId(tokenId));
        if (rank == 0) rank = ticket.totalTickets() + 1; // after every ranked winner
        return start + ((rank - 1) / batchSize) * batchSeconds;
    }

    function _open() private view {
        require(!ticket.cancelled(), "event cancelled");
        require(!settled, "seating closed");
        require(seatDeadline == 0 || block.timestamp <= seatDeadline, "seating closed");
    }

    function zoneCount() external view returns (uint256) {
        return zones.length;
    }

    function zone(uint256 i) external view returns (string memory name, uint256 surcharge, uint16 rows, uint16 cols) {
        Zone storage z = zones[i];
        return (z.name, z.surcharge, z.rows, z.cols);
    }

    /// @notice Taken seats of one zone, row-major (rows * cols).
    function occupancy(uint256 zi) external view returns (bool[] memory taken) {
        Zone storage z = zones[zi];
        taken = new bool[](uint256(z.rows) * z.cols);
        for (uint256 r = 0; r < z.rows; r++) {
            for (uint256 c = 0; c < z.cols; c++) {
                taken[r * z.cols + c] = seatToken[seatKey(zi, r, c)] != 0;
            }
        }
    }

    function seatOf(uint256 tokenId) external view returns (bool has, uint256 zi, uint256 row, uint256 col) {
        uint256 k = tokenSeat[tokenId];
        if (k == 0) return (false, 0, 0, 0);
        k -= 1;
        return (true, k >> 32, (k >> 16) & 0xffff, k & 0xffff);
    }

    /// @notice The ticket holder picks a free seat and pays its zone surcharge.
    function pickSeat(uint256 tokenId, uint256 zi, uint256 row, uint256 col) external payable nonReentrant {
        address sender = _msgSender();
        _open();
        require(mode != 2, "seats are assigned");
        require(ticket.ownerOf(tokenId) == sender, "not the ticket holder");
        require(!ticket.tokenIsBlindBox(tokenId), "blind box seats are assigned");
        require(block.timestamp >= batchStart(tokenId), "not your batch yet");
        require(tokenSeat[tokenId] == 0, "already seated");
        require(zi < zones.length, "unknown zone");
        Zone storage z = zones[zi];
        require(row < z.rows && col < z.cols, "no such seat");
        uint256 key = seatKey(zi, row, col);
        require(seatToken[key] == 0, "seat taken");
        require(msg.value == z.surcharge, "pay exact zone surcharge");
        seatToken[key] = tokenId + 1;
        tokenSeat[tokenId] = key + 1;
        payer[tokenId] = sender;
        paid[tokenId] = msg.value;
        emit SeatPicked(tokenId, zi, row, col, msg.value);
    }

    /// @notice Free the seat of a returned ticket (or any ticket after a
    /// cancellation) and refund its surcharge. Anyone may call.
    function release(uint256 tokenId) external nonReentrant {
        require(ticket.tokenRefunded(tokenId) || ticket.cancelled(), "ticket still valid");
        uint256 k = tokenSeat[tokenId];
        uint256 zw = tokenZone[tokenId];
        require(k != 0 || zw != 0, "no seat");
        if (k != 0) {
            delete seatToken[k - 1];
            delete tokenSeat[tokenId];
        } else {
            zoneWant[zw - 1]--;
            autoPending--;
        }
        delete tokenZone[tokenId];
        uint256 refund = settled ? 0 : paid[tokenId];
        address to = payer[tokenId];
        delete paid[tokenId];
        delete payer[tokenId];
        if (refund > 0) {
            (bool ok, ) = payable(to).call{value: refund}("");
            require(ok, "refund failed");
        }
        emit SeatReleased(tokenId, refund);
    }

    // ---- Mode C: choose a zone, seats assigned by draw rank ----
    function pickZone(uint256 tokenId, uint256 zi) external payable nonReentrant {
        address sender = _msgSender();
        _open();
        require(mode == 2, "pick a seat instead");
        require(ticket.ownerOf(tokenId) == sender, "not the ticket holder");
        require(!ticket.tokenIsBlindBox(tokenId), "blind box seats are assigned");
        require(tokenSeat[tokenId] == 0 && tokenZone[tokenId] == 0, "already chosen");
        require(zi < zones.length, "unknown zone");
        Zone storage z = zones[zi];
        require(zoneWant[zi] + _taken(zi) < uint256(z.rows) * z.cols, "zone full");
        require(msg.value == z.surcharge, "pay exact zone surcharge");
        tokenZone[tokenId] = zi + 1;
        zoneWant[zi]++;
        autoPending++;
        payer[tokenId] = sender;
        paid[tokenId] = msg.value;
        emit ZonePicked(tokenId, zi, msg.value);
    }

    function _taken(uint256 zi) private view returns (uint256 n) {
        Zone storage z = zones[zi];
        for (uint256 r = 0; r < z.rows; r++)
            for (uint256 c = 0; c < z.cols; c++) if (seatToken[seatKey(zi, r, c)] != 0) n++;
    }

    /// @notice Mode C: seat zone choosers best-first (front row, centre out),
    /// in draw-rank order. Callers pass tokens sorted by rank (rank 0 last).
    function assignAuto(uint256[] calldata tokenIds) external onlyOrganizer {
        require(mode == 2, "not auto mode");
        uint256 prev;
        for (uint256 t = 0; t < tokenIds.length; t++) {
            uint256 id = tokenIds[t];
            uint256 rank = ticket.rankOf(ticket.tokenMeId(id));
            uint256 key = rank == 0 ? type(uint256).max : rank;
            require(key >= prev, "not in rank order");
            prev = key;
            uint256 zw = tokenZone[id];
            if (zw == 0 || tokenSeat[id] != 0) continue;
            uint256 zi = zw - 1;
            Zone storage z = zones[zi];
            bool placed;
            for (uint256 r = 0; r < z.rows && !placed; r++) {
                uint256 mid = (uint256(z.cols) - 1) / 2;
                for (uint256 j = 0; j < 2 * uint256(z.cols) && !placed; j++) {
                    // centre-out: mid, mid-1, mid+1, mid-2, mid+2, ...
                    if (j % 2 == 1 && (j + 1) / 2 > mid) continue;
                    uint256 c = j % 2 == 0 ? mid + j / 2 : mid - (j + 1) / 2;
                    if (c >= z.cols) continue;
                    uint256 k = seatKey(zi, r, c);
                    if (seatToken[k] == 0) {
                        seatToken[k] = id + 1;
                        tokenSeat[id] = k + 1;
                        placed = true;
                        emit SeatPicked(id, zi, r, c, paid[id]);
                    }
                }
            }
            require(placed, "no free seat");
            zoneWant[zi]--;
            autoPending--;
        }
    }

    /// @notice Give blind-box tickets random free seats (public randomness),
    /// after seating closed and every auto seat is placed.
    function assignBlindSeats(uint256[] calldata tokenIds) external onlyOrganizer {
        require(ticket.drawn(), "draw not run");
        require(seatDeadline == 0 ? settled : block.timestamp > seatDeadline, "seating still open");
        require(autoPending == 0, "auto seats pending");
        bytes32 rnd = ticket.drawRandomness();
        uint256 total;
        for (uint256 i = 0; i < zones.length; i++) total += uint256(zones[i].rows) * zones[i].cols;
        for (uint256 t = 0; t < tokenIds.length; t++) {
            uint256 id = tokenIds[t];
            require(ticket.tokenIsBlindBox(id) && !ticket.tokenRefunded(id), "not a live blind box");
            if (tokenSeat[id] != 0) continue;
            uint256 start = uint256(keccak256(abi.encode(rnd, id))) % total;
            bool placed;
            for (uint256 s = 0; s < total && !placed; s++) {
                (uint256 zi, uint256 r, uint256 c) = _nth((start + s) % total);
                uint256 key = seatKey(zi, r, c);
                if (seatToken[key] == 0) {
                    seatToken[key] = id + 1;
                    tokenSeat[id] = key + 1;
                    placed = true;
                    emit SeatPicked(id, zi, r, c, 0);
                }
            }
            require(placed, "no free seat");
        }
    }

    function _nth(uint256 n) private view returns (uint256 zi, uint256 r, uint256 c) {
        for (zi = 0; zi < zones.length; zi++) {
            uint256 size = uint256(zones[zi].rows) * zones[zi].cols;
            if (n < size) return (zi, n / zones[zi].cols, n % zones[zi].cols);
            n -= size;
        }
        revert("seat index");
    }

    /// @notice After the show: organizer takes the surcharges; seats stay recorded.
    function settle() external onlyOrganizer nonReentrant {
        require(!ticket.cancelled(), "event cancelled");
        settled = true;
        (bool ok, ) = payable(msg.sender).call{value: address(this).balance}("");
        require(ok, "withdraw failed");
    }
}
