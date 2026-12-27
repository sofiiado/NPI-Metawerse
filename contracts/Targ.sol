pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {SafeERC20, IERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Kopalnia} from "./Kopalnia.sol";

contract Targ is ERC721 {
    using SafeERC20 for IERC20;
    using Strings for uint256;

    struct Specimen {
        address finder;
        uint32 seed;
        uint32 score;
        uint64 found;
        bytes32 runId;
        bytes32 logHash;
        bytes32 record;
    }

    struct Loan {
        address lender;
        uint64 due;
        uint32 duration;
        uint128 amount;
        uint128 fee;
    }

    struct Entry {
        uint256 id;
        address owner;
        uint256 genome;
        uint256 price;
        Specimen specimen;
        Loan loan;
    }

    address public constant SINK = 0x000000000000000000000000000000000000dEaD;
    uint256 public constant FINDER_SHARE = 300;
    uint256 public constant BURNED_SHARE = 200;
    uint256 public constant LONGEST_LOAN = 30 days;

    Kopalnia public immutable mine;
    IERC20 public immutable token;
    uint256 public total;

    mapping(uint256 => Specimen) public specimens;
    mapping(uint256 => uint256) public prices;
    mapping(uint256 => Loan) public loans;
    mapping(bytes32 => bool) public kept;

    event Kept(uint256 indexed id, address indexed finder, bytes32 indexed runId, bytes32 record);
    event Priced(uint256 indexed id, uint256 price);
    event Sold(uint256 indexed id, address indexed seller, address indexed buyer, uint256 price);
    event LoanAsked(uint256 indexed id, uint256 amount, uint256 fee, uint256 duration);
    event LoanGiven(uint256 indexed id, address indexed lender, uint256 amount, uint256 fee, uint256 due);
    event LoanRepaid(uint256 indexed id, address indexed lender, uint256 amount);
    event Seized(uint256 indexed id, address indexed lender);

    error NotOwner();
    error NotFinder();
    error NotPaidOut();
    error AlreadyKept();
    error BadSignature();
    error NotForSale();
    error TermsChanged();
    error BadTerms();
    error Pledged();
    error NoLoan();
    error NotDue();
    error NotLender();

    constructor(Kopalnia mine_) ERC721(unicode"Okaz z Głębi", "OKAZ") {
        mine = mine_;
        token = IERC20(address(mine_.token()));
    }

    function keep(Kopalnia.Voucher calldata voucher, bytes calldata signature, bytes32 record) external returns (uint256 id) {
        if (msg.sender != voucher.player) revert NotFinder();
        if (!mine.claimed(voucher.runId)) revert NotPaidOut();
        if (kept[voucher.runId]) revert AlreadyKept();
        if (ECDSA.recover(mine.voucherDigest(voucher), signature) != mine.verifier()) revert BadSignature();
        kept[voucher.runId] = true;
        id = ++total;
        specimens[id] = Specimen(
            voucher.player, voucher.seed, voucher.score, uint64(block.timestamp), voucher.runId, voucher.logHash, record
        );
        _mint(voucher.player, id);
        emit Kept(id, voucher.player, voucher.runId, record);
    }

    function setPrice(uint256 id, uint256 price) external onlyFreeOwner(id) {
        prices[id] = price;
        delete loans[id];
        emit Priced(id, price);
    }

    function buy(uint256 id, uint256 price) external {
        uint256 current = prices[id];
        if (current == 0) revert NotForSale();
        if (current != price) revert TermsChanged();
        address seller = ownerOf(id);
        address finder = specimens[id].finder;
        uint256 royalty = (price * FINDER_SHARE) / 10_000;
        uint256 burned = (price * BURNED_SHARE) / 10_000;
        _transfer(seller, msg.sender, id);
        emit Sold(id, seller, msg.sender, price);
        token.safeTransferFrom(msg.sender, seller, price - royalty - burned);
        token.safeTransferFrom(msg.sender, finder, royalty);
        token.safeTransferFrom(msg.sender, SINK, burned);
    }

    function askLoan(uint256 id, uint128 amount, uint128 fee, uint32 duration) external onlyFreeOwner(id) {
        if (amount == 0 || duration == 0 || duration > LONGEST_LOAN) revert BadTerms();
        delete prices[id];
        loans[id] = Loan(address(0), 0, duration, amount, fee);
        emit LoanAsked(id, amount, fee, duration);
    }

    function cancelLoan(uint256 id) external onlyFreeOwner(id) {
        delete loans[id];
        emit LoanAsked(id, 0, 0, 0);
    }

    function lend(uint256 id, uint128 amount, uint128 fee, uint32 duration) external {
        Loan storage loan = loans[id];
        if (loan.amount == 0) revert NoLoan();
        if (loan.lender != address(0)) revert Pledged();
        if (loan.amount != amount || loan.fee != fee || loan.duration != duration) revert TermsChanged();
        loan.lender = msg.sender;
        loan.due = uint64(block.timestamp) + duration;
        emit LoanGiven(id, msg.sender, amount, fee, loan.due);
        token.safeTransferFrom(msg.sender, ownerOf(id), amount);
    }

    function repay(uint256 id) external {
        Loan memory loan = loans[id];
        if (loan.lender == address(0)) revert NoLoan();
        delete loans[id];
        uint256 owed = uint256(loan.amount) + loan.fee;
        emit LoanRepaid(id, loan.lender, owed);
        token.safeTransferFrom(msg.sender, loan.lender, owed);
    }

    function seize(uint256 id) external {
        Loan memory loan = loans[id];
        if (loan.lender == address(0)) revert NoLoan();
        if (loan.lender != msg.sender) revert NotLender();
        if (block.timestamp <= loan.due) revert NotDue();
        delete loans[id];
        emit Seized(id, loan.lender);
        _transfer(ownerOf(id), loan.lender, id);
    }

    function genomeOf(uint256 id) public view returns (uint256) {
        Specimen storage s = specimens[id];
        return uint256(keccak256(abi.encode(s.runId, s.logHash)));
    }

    function catalog(uint256 from, uint256 count) external view returns (Entry[] memory entries) {
        uint256 last = from + count > total + 1 ? total + 1 : from + count;
        if (from == 0 || from >= last) return entries;
        entries = new Entry[](last - from);
        for (uint256 id = from; id < last; id++) {
            entries[id - from] = Entry(id, ownerOf(id), genomeOf(id), prices[id], specimens[id], loans[id]);
        }
    }

    function royaltyInfo(uint256 id, uint256 price) external view returns (address, uint256) {
        return (specimens[id].finder, (price * FINDER_SHARE) / 10_000);
    }

    function supportsInterface(bytes4 id) public view override returns (bool) {
        return id == 0x2a55205a || super.supportsInterface(id);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        uint256 genome = genomeOf(id);
        bytes memory head = abi.encodePacked(
            '{"name":"', _rarity(genome), " ", _kind(genome), " #", id.toString(),
            unicode'","description":"Kryształ z przebiegu potwierdzonego przez weryfikator gry Głębia.","image":"data:image/svg+xml;base64,',
            Base64.encode(_image(genome))
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes.concat(head, _traits(id, genome))));
    }

    function _traits(uint256 id, uint256 genome) private view returns (bytes memory) {
        bytes memory look = abi.encodePacked(
            unicode'"},{"trait_type":"odmiana","value":"', _kind(genome),
            unicode'"},{"trait_type":"czystość","value":', _purity(genome).toString()
        );
        return abi.encodePacked(
            '","record":"ipfs://f01551220', _hex(specimens[id].record),
            unicode'","attributes":[{"trait_type":"rzadkość","value":"', _rarity(genome),
            look,
            '},{"trait_type":"wynik","value":', uint256(specimens[id].score).toString(), "}]}"
        );
    }

    function _update(address to, uint256 id, address auth) internal override returns (address from) {
        if (loans[id].lender != address(0)) revert Pledged();
        from = super._update(to, id, auth);
        if (from != address(0)) {
            delete prices[id];
            delete loans[id];
        }
    }

    function _kind(uint256 genome) private pure returns (string memory) {
        return ["akwamaryn", "kwarc", "cytryn", "ametyst", "szafir", "oliwin"][genome % 6];
    }

    function _color(uint256 genome) private pure returns (string memory) {
        return ["35d9cf", "ff5f9e", "ffac2e", "9b6bff", "3f86ff", "9be24a"][genome % 6];
    }

    function _rarity(uint256 genome) private pure returns (string memory) {
        uint256 roll = (genome >> 16) % 1000;
        if (roll < 20) return "legendarny";
        if (roll < 120) return "epicki";
        if (roll < 400) return "rzadki";
        return "pospolity";
    }

    function _purity(uint256 genome) private pure returns (uint256) {
        return ((genome >> 48) % 100) + 1;
    }

    function _image(uint256 genome) private pure returns (bytes memory) {
        string memory color = _color(genome);
        string memory turn = ((genome >> 80) % 40).toString();
        return abi.encodePacked(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#071318"/><g transform="rotate(',
            turn, ' 100 100) translate(0 6)" fill="#', color,
            '"><path d="M100 14l22 34-8 116-14 12z"/><path opacity=".6" d="M100 14L78 48l8 116 14 12z"/><path opacity=".8" d="M54 72l17 18 11 78-18-6z"/><path opacity=".45" d="M150 60l-19 26-9 80 19-7z"/></g></svg>'
        );
    }

    function _hex(bytes32 value) private pure returns (string memory) {
        bytes memory digits = "0123456789abcdef";
        bytes memory text = new bytes(64);
        for (uint256 i = 0; i < 32; i++) {
            text[i * 2] = digits[uint8(value[i]) >> 4];
            text[i * 2 + 1] = digits[uint8(value[i]) & 15];
        }
        return string(text);
    }

    modifier onlyFreeOwner(uint256 id) {
        if (ownerOf(id) != msg.sender) revert NotOwner();
        if (loans[id].lender != address(0)) revert Pledged();
        _;
    }
}
