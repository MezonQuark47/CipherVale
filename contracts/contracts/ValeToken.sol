// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title ValeToken
/// @notice Test-only ERC-7984 confidential token used for Ciphervale entry fees, with a public faucet.
/// @dev This project is not audited, endorsed or operated by Zama. Use at your own risk.
contract ValeToken is ZamaEthereumConfig, ERC7984 {
    uint64 public constant FAUCET_AMOUNT = 100 * 1e6; // 100 VALE (6 decimals)
    uint256 public constant FAUCET_COOLDOWN = 1 hours;

    mapping(address account => uint256 timestamp) public lastFaucet;

    error FaucetCooldown(uint256 availableAt);

    constructor() ERC7984("Vale Coin", "VALE", "") {}

    /// @notice Mint FAUCET_AMOUNT confidential VALE to the caller (once per cooldown).
    function faucet() external {
        uint256 next = lastFaucet[msg.sender] + FAUCET_COOLDOWN;
        if (lastFaucet[msg.sender] != 0 && block.timestamp < next) revert FaucetCooldown(next);
        lastFaucet[msg.sender] = block.timestamp;
        _mint(msg.sender, FHE.asEuint64(FAUCET_AMOUNT));
    }
}
