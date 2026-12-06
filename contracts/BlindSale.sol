// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/metatx/ERC2771Context.sol";
import "./MeTicketRegistry.sol";

interface IBlindTicket {
    function owner() external view returns (address);
    function drawn() external view returns (bool);
    function cancelled() external view returns (bool);
    function ticketPrice() external view returns (uint256);
    function totalTickets() external view returns (uint256);
    function generalClaimed() external view returns (uint256);
    function generalReturned() external view returns (uint256);
    function blindBoxClaimed() external view returns (uint256);
    function getWinners() external view returns (bytes32[] memory);
    function getDrawOrder() external view returns (uint32[] memory);
    function groupIds(uint256 i) external view returns (uint256);
    function groupMembers(uint256 gid, uint256 i) external view returns (bytes32);
    function holdsTicket(bytes32 meId) external view returns (bool);
    function registrants(bytes32 meId) external view returns (
        bytes32, address wallet, uint256, uint8, bool isWinner, uint256, bool, bool, bool, bool dropped, bool exists);
    function closeGeneral() external;
    function mintBlind(address to, bytes32 meId) external payable;
}

/// @title ME Ticket blind-box clearance sale (one per event).
/// @notice After the general sale is done (every current winner holds a
/// ticket), the organizer may sell some or all of the remaining seats as
/// cheaper blind-box tickets. Seats are given at random later (SeatMap).
/// Also hosts the waitlist views moved out of TicketNFT for size.
contract BlindSale is ERC2771Context, ReentrancyGuard {
    IBlindTicket public immutable ticket;

    bool public opened;
    bool public openToAll; // also sell to KYC'd newcomers (relayed only)
    uint64 public deadline;
    uint256 public count;
    uint256 public price;
    uint256 public sold;
    mapping(bytes32 => bool) public bought;

    event Opened(uint256 count, uint256 price, uint64 deadline, bool openToAll);
    event Bought(bytes32 indexed meId, address indexed buyer, uint256 price);

    constructor(address _ticket, address _registry) ERC2771Context(IMeTicketRegistry(_registry).forwarder()) {
        ticket = IBlindTicket(_ticket);
    }

    /// @notice Tickets not held by anyone right now.
    function remaining() public view returns (uint256) {
        uint256 live = ticket.generalClaimed() - ticket.generalReturned() + ticket.blindBoxClaimed();
        uint256 total = ticket.totalTickets();
        return live >= total ? 0 : total - live;
    }

    /// @notice True when every current winner already holds a ticket.
    function generalDone() public view returns (bool) {
        return ticket.drawn() && ticket.getWinners().length == ticket.generalClaimed() - ticket.generalReturned();
    }

    function open(uint256 _count, uint256 _price, uint64 _deadline, bool _openToAll) external {
        require(msg.sender == ticket.owner(), "organizer only");
        require(!opened, "already opened");
        require(!ticket.cancelled(), "event cancelled");
        require(generalDone(), "general sale not done");
        require(_count > 0 && _count <= remaining(), "bad count");
        require(_price < ticket.ticketPrice(), "price not below general");
        require(_deadline > block.timestamp, "bad deadline");
        opened = true;
        count = _count;
        price = _price;
        deadline = _deadline;
        openToAll = _openToAll;
        ticket.closeGeneral();
        emit Opened(_count, _price, _deadline, _openToAll);
    }

    /// @notice Registrants buy with their own wallet; a newcomer (not
    /// registered) only through the relayer, which vouches for the ME ID
    /// (KYC checked off-chain, as for registration). People who dropped a
    /// won ticket (returned or let it expire) cannot buy.
    function eligible(bytes32 meId, address buyer, bool relayed) public view returns (bool) {
        if (meId == bytes32(0) || bought[meId] || ticket.holdsTicket(meId)) return false;
        (, address wallet, , , , , , , , bool dropped, bool exists) = ticket.registrants(meId);
        if (exists) return wallet == buyer && !dropped;
        return openToAll && relayed;
    }

    function buy(bytes32 meId) external payable nonReentrant {
        address buyer = _msgSender();
        require(opened && block.timestamp <= deadline, "sale closed");
        require(sold < count, "sold out");
        require(msg.value == price, "pay exact price");
        require(eligible(meId, buyer, isTrustedForwarder(msg.sender)), "not eligible");
        bought[meId] = true;
        sold++;
        ticket.mintBlind{value: msg.value}(buyer, meId);
        emit Bought(meId, buyer, msg.value);
    }

    // ---- Waitlist views (moved from TicketNFT) ----
    function _onWaitlist(bytes32 meId) internal view returns (bool) {
        (, , , , bool isWinner, , , , , bool dropped, bool exists) = ticket.registrants(meId);
        return exists && !isWinner && !dropped && !ticket.holdsTicket(meId);
    }

    function _members(uint256 gi) internal view returns (bytes32[] memory out) {
        uint256 gid = ticket.groupIds(gi);
        bytes32[4] memory buf;
        uint256 n;
        for (; n < 4; n++) {
            try ticket.groupMembers(gid, n) returns (bytes32 m) { buf[n] = m; } catch { break; }
        }
        out = new bytes32[](n);
        for (uint256 i = 0; i < n; i++) out[i] = buf[i];
    }

    function getWaitlist() external view returns (bytes32[] memory list) {
        if (!ticket.drawn()) return list;
        uint32[] memory order = ticket.getDrawOrder();
        bytes32[] memory tmp = new bytes32[](order.length * 4);
        uint256 c;
        for (uint256 o = 0; o < order.length; o++) {
            bytes32[] memory ms = _members(order[o]);
            for (uint256 i = 0; i < ms.length; i++) if (_onWaitlist(ms[i])) tmp[c++] = ms[i];
        }
        list = new bytes32[](c);
        for (uint256 i = 0; i < c; i++) list[i] = tmp[i];
    }

    function waitlistPositionOf(bytes32 meId) external view returns (uint256) {
        if (!ticket.drawn() || !_onWaitlist(meId)) return 0;
        uint32[] memory order = ticket.getDrawOrder();
        uint256 pos;
        for (uint256 o = 0; o < order.length; o++) {
            bytes32[] memory ms = _members(order[o]);
            for (uint256 i = 0; i < ms.length; i++) {
                if (!_onWaitlist(ms[i])) continue;
                pos++;
                if (ms[i] == meId) return pos;
            }
        }
        return 0;
    }
}
