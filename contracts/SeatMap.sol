// SPDX-License-Identifier: MIT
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

    event SeatMapSet(uint256 zones, uint256 seats);
    event SeatPicked(uint256 indexed tokenId, uint256 zone, uint256 row, uint256 col, uint256 surcharge);
    event SeatReleased(uint256 indexed tokenId, uint256 refund);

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
        require(!ticket.cancelled(), "event cancelled");
        require(!settled, "seating closed");
        require(ticket.ownerOf(tokenId) == sender, "not the ticket holder");
        require(!ticket.tokenIsBlindBox(tokenId), "blind box seats are assigned");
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
        require(k != 0, "no seat");
        delete seatToken[k - 1];
        delete tokenSeat[tokenId];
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

    /// @notice Give blind-box tickets random free seats (public randomness).
    function assignBlindSeats(uint256[] calldata tokenIds) external onlyOrganizer {
        require(ticket.drawn(), "draw not run");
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
