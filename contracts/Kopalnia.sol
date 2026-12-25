pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Okruch} from "./Okruch.sol";

contract Kopalnia is EIP712, Ownable2Step, Pausable {
    struct Voucher {
        address player;
        bytes32 runId;
        bytes32 logHash;
        uint32 seed;
        uint32 score;
        uint64 deadline;
    }

    bytes32 private constant VOUCHER_TYPE =
        keccak256("Voucher(address player,bytes32 runId,bytes32 logHash,uint32 seed,uint32 score,uint64 deadline)");

    uint256 public constant UNIT = 1e18;

    Okruch public immutable token;
    address public verifier;
    uint32 public runLimit;
    uint32 public playerDailyLimit;
    uint32 public globalDailyLimit;

    mapping(bytes32 => bool) public claimed;
    mapping(uint256 => uint256) public paidOnDay;
    mapping(address => mapping(uint256 => uint256)) public paidToPlayerOnDay;

    event Claimed(address indexed player, bytes32 indexed runId, bytes32 logHash, uint32 seed, uint32 score);
    event VerifierChanged(address indexed verifier);
    event LimitsChanged(uint32 runLimit, uint32 playerDailyLimit, uint32 globalDailyLimit);

    error VoucherExpired();
    error AlreadyClaimed();
    error BadSignature();
    error RunLimitExceeded();
    error PlayerLimitExceeded();
    error GlobalLimitExceeded();
    error ZeroAddress();

    constructor(address verifier_, uint32 runLimit_, uint32 playerDailyLimit_, uint32 globalDailyLimit_)
        EIP712("Kopalnia", "1")
        Ownable(msg.sender)
    {
        token = new Okruch(address(this));
        _setVerifier(verifier_);
        _setLimits(runLimit_, playerDailyLimit_, globalDailyLimit_);
    }

    function claim(Voucher calldata voucher, bytes calldata signature) external whenNotPaused {
        if (block.timestamp > voucher.deadline) revert VoucherExpired();
        if (claimed[voucher.runId]) revert AlreadyClaimed();
        if (voucher.score > runLimit) revert RunLimitExceeded();
        if (ECDSA.recover(voucherDigest(voucher), signature) != verifier) revert BadSignature();

        uint256 day = block.timestamp / 1 days;
        uint256 playerTotal = paidToPlayerOnDay[voucher.player][day] + voucher.score;
        if (playerTotal > playerDailyLimit) revert PlayerLimitExceeded();
        uint256 total = paidOnDay[day] + voucher.score;
        if (total > globalDailyLimit) revert GlobalLimitExceeded();

        claimed[voucher.runId] = true;
        paidToPlayerOnDay[voucher.player][day] = playerTotal;
        paidOnDay[day] = total;

        emit Claimed(voucher.player, voucher.runId, voucher.logHash, voucher.seed, voucher.score);
        token.mint(voucher.player, uint256(voucher.score) * UNIT);
    }

    function voucherDigest(Voucher calldata voucher) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    VOUCHER_TYPE,
                    voucher.player,
                    voucher.runId,
                    voucher.logHash,
                    voucher.seed,
                    voucher.score,
                    voucher.deadline
                )
            )
        );
    }

    function setVerifier(address verifier_) external onlyOwner {
        _setVerifier(verifier_);
    }

    function setLimits(uint32 run, uint32 playerDaily, uint32 globalDaily) external onlyOwner {
        _setLimits(run, playerDaily, globalDaily);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function _setVerifier(address verifier_) private {
        if (verifier_ == address(0)) revert ZeroAddress();
        verifier = verifier_;
        emit VerifierChanged(verifier_);
    }

    function _setLimits(uint32 run, uint32 playerDaily, uint32 globalDaily) private {
        runLimit = run;
        playerDailyLimit = playerDaily;
        globalDailyLimit = globalDaily;
        emit LimitsChanged(run, playerDaily, globalDaily);
    }
}
