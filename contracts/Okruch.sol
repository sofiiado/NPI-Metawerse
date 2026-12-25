pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract Okruch is ERC20 {
    address public immutable mine;

    error OnlyMine();

    constructor(address mine_) ERC20("Okruch", "OKR") {
        mine = mine_;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != mine) revert OnlyMine();
        _mint(to, amount);
    }
}
