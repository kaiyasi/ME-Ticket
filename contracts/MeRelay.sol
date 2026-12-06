// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/access/Ownable.sol";

/// @title ME Ticket — trusted relay (ERC-2771 forwarder)
/// @notice The ME Pass browser extension cannot sign EVM transactions, so
/// fans act through the ME Ticket backend. The backend verifies the fan's
/// ME Pass (Cosmos) signature and checks their ME ID KYC level, then calls
/// relay(): the target receives the call with the fan's address appended
/// (ERC-2771) and treats the fan as the caller. Only relayer keys the owner
/// approved can relay; every relayed call is logged. Any MEC sent with the
/// call (ticket payment the fan made to the platform) is forwarded.
contract MeRelay is Ownable {
    mapping(address => bool) public isRelayer;

    event RelayerSet(address indexed relayer, bool allowed);
    event Relayed(address indexed relayer, address indexed user, address indexed target, bytes4 selector);

    constructor(address _owner) Ownable(_owner) {}

    function setRelayer(address relayer, bool allowed) external onlyOwner {
        isRelayer[relayer] = allowed;
        emit RelayerSet(relayer, allowed);
    }

    function relay(address target, address user, bytes calldata data) external payable returns (bytes memory ret) {
        require(isRelayer[msg.sender], "not a relayer");
        require(user != address(0), "user required");
        require(data.length >= 4, "no call");
        bool ok;
        (ok, ret) = target.call{value: msg.value}(abi.encodePacked(data, user));
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        emit Relayed(msg.sender, user, target, bytes4(data[:4]));
    }
}
