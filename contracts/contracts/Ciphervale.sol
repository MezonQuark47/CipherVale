// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint32, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

/// @title Ciphervale
/// @notice Hidden-role social deduction game. Roles are dealt with onchain FHE randomness, night actions and
/// day ballots are encrypted, and only the outcome of each phase is ever decrypted (and verified onchain).
/// Nobody - host, deployer or server - knows who the Shades are.
/// @dev This project is not audited, endorsed or operated by Zama. Use at your own risk.
contract Ciphervale is ZamaEthereumConfig, IERC7984Receiver {
    // ---------------------------------------------------------------------------------------------
    // Types and constants
    // ---------------------------------------------------------------------------------------------

    enum Phase {
        None,
        Lobby,
        Night,
        NightReveal,
        Day,
        DayReveal,
        FinalReveal,
        Ended,
        Cancelled
    }

    enum Team {
        None,
        Village,
        Shades
    }

    uint8 public constant VILLAGER = 0;
    uint8 public constant SHADE = 1;
    uint8 public constant ORACLE = 2;
    uint8 public constant WARDEN = 3;
    /// @notice Neutral role (optional per table): wins if the village banishes them by day.
    uint8 public constant JESTER = 4;

    /// @notice Private notice codes (encrypted, readable only by the acting player).
    uint8 public constant NOTICE_OK = 0;
    uint8 public constant NOTICE_SHIELD_VOID = 1;

    /// @notice Sentinel for "no seat" (nobody died / nobody banished) and "role unknown".
    uint8 public constant NO_SEAT = 255;

    uint8 public constant MIN_PLAYERS = 5;
    uint8 public constant MAX_PLAYERS = 8;
    uint32 public constant MIN_PHASE_SECONDS = 30;
    uint32 public constant MAX_PHASE_SECONDS = 1 days;
    uint256 public constant MAX_MESSAGE_LENGTH = 280;
    /// @notice A table nobody started within this time may be cancelled (and refunded) by anyone.
    uint64 public constant LOBBY_SECONDS = 6 hours;

    /// @notice The only ERC-7984 token paid tables may use (set once at deployment).
    address public immutable STAKE_TOKEN;

    struct Game {
        address host;
        Phase phase;
        Team winner;
        uint8 maxPlayers;
        uint8 playerCount;
        uint8 shadeCount;
        uint8 aliveMask;
        uint8 actedMask;
        uint8 deadShades;
        uint8 lastVictim;
        uint8 lastBanished;
        uint8 winnerCount;
        uint16 round;
        uint32 nightSeconds;
        uint32 daySeconds;
        uint64 deadline;
        uint64 entryFee;
        address token;
        bool withJester;
        bool jesterWon;
    }

    // ---------------------------------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------------------------------

    uint256 public gameCount;
    mapping(uint256 gameId => Game game) private _games;
    mapping(uint256 gameId => mapping(uint8 seat => address)) private _seatPlayer;
    mapping(uint256 gameId => mapping(address player => uint8)) private _seatPlusOne;

    // Encrypted per-seat state
    mapping(uint256 gameId => mapping(uint8 seat => euint8)) private _role;
    mapping(uint256 gameId => mapping(uint8 seat => ebool)) private _isShade;
    mapping(uint256 gameId => mapping(uint8 seat => euint8)) private _shadeMask;
    mapping(uint256 gameId => mapping(uint8 seat => euint8)) private _tally;
    mapping(uint256 gameId => mapping(uint8 seat => ebool)) private _guarded;
    /// @dev Seat the Warden effectively shielded last night (NO_SEAT if none), and the one being chosen tonight.
    /// The Warden cannot shield the same seat two nights in a row; a repeated choice silently has no effect.
    mapping(uint256 gameId => euint8 seat) private _lastGuard;
    mapping(uint256 gameId => euint8 seat) private _nextGuard;

    // Night log: every encrypted night action, kept so the whole game can be replayed and audited at the end.
    mapping(uint256 gameId => mapping(uint16 round => mapping(uint8 seat => euint8))) private _nightAction;
    mapping(uint256 gameId => uint16[] keys) private _nightLogKeys; // (round << 8) | seat
    mapping(uint256 gameId => bytes32[] handles) private _nightLogHandles;
    mapping(uint256 gameId => bool verified) public nightLogVerified;

    /// @dev Encrypted per-player notice for actions that cannot revert without leaking a role
    /// (the Zama "encrypted error code" pattern). Every night action gets one, so they all look alike.
    mapping(uint256 gameId => mapping(uint16 round => mapping(uint8 seat => euint8))) private _notice;
    mapping(uint256 gameId => mapping(uint16 round => mapping(uint8 seat => ebool))) private _insight;

    // Stakes (ERC-7984)
    mapping(uint256 gameId => mapping(uint8 seat => ebool)) private _paid;
    mapping(uint256 gameId => euint64 pot) private _pot;
    mapping(uint256 gameId => euint64 share) private _share;
    mapping(uint256 gameId => mapping(uint8 seat => bool)) private _claimed;

    // Public decryption bookkeeping
    mapping(uint256 gameId => bytes32[] handles) private _pending;
    /// @dev Revealed role + 1 (0 = still hidden).
    mapping(uint256 gameId => mapping(uint8 seat => uint8)) private _revealedRolePlusOne;

    // ---------------------------------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------------------------------

    event GameCreated(uint256 indexed gameId, address indexed host, uint8 maxPlayers, address token, uint64 entryFee);
    event PlayerJoined(uint256 indexed gameId, address indexed player, uint8 seat);
    event GameCancelled(uint256 indexed gameId);
    event RolesDealt(uint256 indexed gameId, uint8 playerCount, uint8 shadeCount);
    event PhaseChanged(uint256 indexed gameId, Phase phase, uint16 round, uint64 deadline);
    event NightActionSubmitted(uint256 indexed gameId, uint16 round, uint8 seat);
    event DayVoteSubmitted(uint256 indexed gameId, uint16 round, uint8 seat);
    event RevealRequested(uint256 indexed gameId, Phase phase, bytes32[] handles);
    event PlayerDied(uint256 indexed gameId, uint16 round, uint8 seat, uint8 role, bool atNight);
    event NobodyDied(uint256 indexed gameId, uint16 round, bool atNight);
    event GameEnded(uint256 indexed gameId, Team winner);
    event JesterWon(uint256 indexed gameId, uint16 round, uint8 seat);
    event NightLogVerified(uint256 indexed gameId, uint16[] keys, uint8[] targets);
    event RolesAudited(uint256 indexed gameId, uint8[] roles);
    event Said(uint256 indexed gameId, uint16 round, uint8 seat, string text);
    event Claimed(uint256 indexed gameId, address indexed player);

    // ---------------------------------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------------------------------

    error InvalidConfig();
    error WrongPhase(Phase expected, Phase actual);
    error NotHost();
    error NotPlayer();
    error NotAlive();
    error AlreadyJoined();
    error LobbyFull();
    error NotEnoughPlayers();
    error AlreadyActed();
    error PhaseNotOver();
    error PhaseExpired();
    error FeeRequired();
    error NoFee();
    error UnknownToken();
    error MessageTooLong();
    error BadCleartexts();
    error NotWinner();
    error AlreadyClaimed();
    error AlreadyVerified();

    constructor(address stakeToken_) {
        STAKE_TOKEN = stakeToken_;
    }

    // ---------------------------------------------------------------------------------------------
    // Lobby
    // ---------------------------------------------------------------------------------------------

    /// @notice Create a game. Free games seat the host immediately; paid games are joined by sending the
    /// exact entry fee with `token.confidentialTransferAndCall(ciphervale, fee, proof, abi.encode(gameId))`.
    function createGame(
        uint8 maxPlayers,
        uint32 nightSeconds,
        uint32 daySeconds,
        address token,
        uint64 entryFee,
        bool withJester
    ) external returns (uint256 gameId) {
        if (maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS) revert InvalidConfig();
        if (nightSeconds < MIN_PHASE_SECONDS || nightSeconds > MAX_PHASE_SECONDS) revert InvalidConfig();
        if (daySeconds < MIN_PHASE_SECONDS || daySeconds > MAX_PHASE_SECONDS) revert InvalidConfig();
        if ((token == address(0)) != (entryFee == 0)) revert InvalidConfig();
        if (token != address(0) && token != STAKE_TOKEN) revert UnknownToken();

        gameId = ++gameCount;
        Game storage g = _games[gameId];
        g.host = msg.sender;
        g.phase = Phase.Lobby;
        g.maxPlayers = maxPlayers;
        g.nightSeconds = nightSeconds;
        g.daySeconds = daySeconds;
        g.token = token;
        g.entryFee = entryFee;
        g.lastVictim = NO_SEAT;
        g.lastBanished = NO_SEAT;
        g.withJester = withJester;
        // In the lobby the deadline is when anyone may cancel a table its host abandoned.
        g.deadline = uint64(block.timestamp) + LOBBY_SECONDS;

        emit GameCreated(gameId, msg.sender, maxPlayers, token, entryFee);

        if (token == address(0)) {
            _seat(gameId, msg.sender);
        } else {
            euint64 pot = FHE.asEuint64(0);
            FHE.allowThis(pot);
            _pot[gameId] = pot;
        }
    }

    /// @notice Join a free game.
    function join(uint256 gameId) external {
        if (_games[gameId].token != address(0)) revert FeeRequired();
        _seat(gameId, msg.sender);
    }

    /// @notice ERC-7984 transfer-and-call hook used to join paid games. The transfer is accepted (and the player
    /// marked as paid) only if the encrypted amount equals the entry fee; otherwise the token refunds it and the
    /// player is seated as unpaid (they can play but can never claim a share of the pot).
    function onConfidentialTransferReceived(
        address,
        address from,
        euint64 amount,
        bytes calldata data
    ) external returns (ebool) {
        uint256 gameId = abi.decode(data, (uint256));
        Game storage g = _games[gameId];
        if (g.token == address(0)) revert NoFee();
        if (msg.sender != g.token) revert UnknownToken();

        uint8 seat = _seat(gameId, from);

        ebool exact = FHE.eq(amount, g.entryFee);
        FHE.allowThis(exact);
        FHE.allow(exact, from); // the payer can check whether the fee was accepted or refunded
        _paid[gameId][seat] = exact;

        euint64 pot = FHE.add(_pot[gameId], FHE.select(exact, amount, FHE.asEuint64(0)));
        FHE.allowThis(pot);
        _pot[gameId] = pot;

        FHE.allowTransient(exact, msg.sender);
        return exact;
    }

    /// @notice Cancel a game that has not started; paid players are refunded. The host can cancel at any time,
    /// anyone else once the table has waited LOBBY_SECONDS (so an absent host cannot lock the fees).
    function cancelGame(uint256 gameId) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Lobby);
        if (msg.sender != g.host && block.timestamp < g.deadline) revert NotHost();
        g.phase = Phase.Cancelled;

        if (g.token != address(0)) {
            for (uint8 s = 0; s < g.playerCount; ++s) {
                euint64 refund = FHE.select(_paid[gameId][s], FHE.asEuint64(g.entryFee), FHE.asEuint64(0));
                FHE.allowTransient(refund, g.token);
                IERC7984(g.token).confidentialTransfer(_seatPlayer[gameId][s], refund);
            }
        }
        emit GameCancelled(gameId);
    }

    /// @notice Host starts the game: roles are dealt with onchain FHE randomness and the first night begins.
    /// @dev Each seat draws a random 32-bit key; seats are ranked by key (seat index breaks ties) and the rank
    /// decides the role. This yields a uniformly random permutation that nobody can see.
    function startGame(uint256 gameId) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Lobby);
        if (msg.sender != g.host) revert NotHost();
        uint8 n = g.playerCount;
        if (n < MIN_PLAYERS) revert NotEnoughPlayers();

        uint8 shades = n > 6 ? 2 : 1;
        g.shadeCount = shades;
        g.aliveMask = uint8((uint16(1) << n) - 1);

        euint8[] memory ranks = _drawRanks(n);
        euint8 mask = FHE.asEuint8(0);
        for (uint8 s = 0; s < n; ++s) {
            (euint8 role, ebool shade) = _roleForRank(ranks[s], shades, g.withJester);
            FHE.allowThis(role);
            FHE.allow(role, _seatPlayer[gameId][s]);
            FHE.allowThis(shade);
            _role[gameId][s] = role;
            _isShade[gameId][s] = shade;
            mask = FHE.or(mask, FHE.select(shade, FHE.asEuint8(uint8(1) << s), FHE.asEuint8(0)));
        }

        // Shades learn who their fellow Shades are; everyone else gets an encrypted zero.
        for (uint8 s = 0; s < n; ++s) {
            euint8 view_ = FHE.select(_isShade[gameId][s], mask, FHE.asEuint8(0));
            FHE.allowThis(view_);
            FHE.allow(view_, _seatPlayer[gameId][s]);
            _shadeMask[gameId][s] = view_;
        }

        emit RolesDealt(gameId, n, shades);
        _beginNight(gameId, g);
    }

    // ---------------------------------------------------------------------------------------------
    // Night
    // ---------------------------------------------------------------------------------------------

    /// @notice Every alive player submits one encrypted target seat each night. Villagers' targets are ignored,
    /// so all transactions look the same. Shades vote a victim, the Warden protects, the Oracle inspects.
    function submitNightAction(uint256 gameId, externalEuint8 encryptedTarget, bytes calldata inputProof) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Night);
        uint8 me = _actingSeat(gameId, g);

        euint8 target = FHE.fromExternal(encryptedTarget, inputProof);
        euint8 myRole = _role[gameId][me];
        ebool iAmShade = _isShade[gameId][me];
        ebool iAmWarden = FHE.eq(myRole, WARDEN);
        // Shielding the seat shielded last night has no effect (no revert: that would expose the Warden).
        ebool freshGuard = FHE.ne(target, _lastGuard[gameId]);
        ebool guarding = FHE.and(iAmWarden, freshGuard);
        euint8 nextGuard = FHE.select(
            iAmWarden,
            FHE.select(freshGuard, target, FHE.asEuint8(NO_SEAT)),
            _nextGuard[gameId]
        );
        FHE.allowThis(nextGuard);
        _nextGuard[gameId] = nextGuard;
        ebool sawShade = FHE.asEbool(false);

        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            ebool hit = FHE.eq(target, s);

            // A Shade's mark on a Shade (a fellow Shade or itself) does not count.
            ebool mark = FHE.and(FHE.and(iAmShade, hit), FHE.not(_isShade[gameId][s]));
            euint8 tally = FHE.add(_tally[gameId][s], FHE.asEuint8(mark));
            FHE.allowThis(tally);
            _tally[gameId][s] = tally;

            ebool guarded = FHE.or(_guarded[gameId][s], FHE.and(guarding, hit));
            FHE.allowThis(guarded);
            _guarded[gameId][s] = guarded;

            sawShade = FHE.or(sawShade, FHE.and(hit, _isShade[gameId][s]));
        }

        ebool insight = FHE.and(FHE.eq(myRole, ORACLE), sawShade);
        FHE.allowThis(insight);
        FHE.allow(insight, msg.sender);
        _insight[gameId][g.round][me] = insight;

        _logNightAction(gameId, g.round, me, target, FHE.and(iAmWarden, FHE.not(freshGuard)));

        g.actedMask |= uint8(1) << me;
        emit NightActionSubmitted(gameId, g.round, me);
    }

    /// @notice Close the night once every alive player acted or the deadline passed. Computes the encrypted
    /// victim (most Shade votes, ties -> lowest seat, cancelled if guarded) and their role, and marks only those
    /// two values publicly decryptable.
    function closeNight(uint256 gameId) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Night);
        _expectPhaseOver(g);

        (euint8 best, euint8 idx) = (FHE.asEuint8(0), FHE.asEuint8(NO_SEAT));
        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            euint8 t = _tally[gameId][s];
            ebool higher = FHE.gt(t, best);
            best = FHE.select(higher, t, best);
            idx = FHE.select(higher, FHE.asEuint8(s), idx);
        }

        ebool saved = FHE.asEbool(false);
        euint8 victimRole = FHE.asEuint8(NO_SEAT);
        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            ebool isVictim = FHE.eq(idx, s);
            saved = FHE.or(saved, FHE.and(isVictim, _guarded[gameId][s]));
            victimRole = FHE.select(isVictim, _role[gameId][s], victimRole);
        }
        euint8 victim = FHE.select(saved, FHE.asEuint8(NO_SEAT), idx);
        victimRole = FHE.select(saved, FHE.asEuint8(NO_SEAT), victimRole);

        _requestReveal(gameId, g, Phase.NightReveal, victim, victimRole);
    }

    /// @notice Submit the KMS-signed cleartexts of the night outcome. Verified onchain; forged values revert.
    function resolveNight(uint256 gameId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.NightReveal);
        (uint8 seat, uint8 role) = _verifyOutcome(gameId, cleartexts, decryptionProof);
        g.lastVictim = seat;
        _applyOutcome(gameId, g, seat, role, true);
        if (g.phase == Phase.NightReveal) _beginDay(gameId, g);
    }

    // ---------------------------------------------------------------------------------------------
    // Day
    // ---------------------------------------------------------------------------------------------

    /// @notice Public table talk for alive players.
    function say(uint256 gameId, string calldata text) external {
        Game storage g = _games[gameId];
        if (g.phase != Phase.Lobby && g.phase != Phase.Day) revert WrongPhase(Phase.Day, g.phase);
        if (bytes(text).length > MAX_MESSAGE_LENGTH) revert MessageTooLong();
        uint8 seat = _seatOf(gameId, msg.sender);
        if (g.phase == Phase.Day && !_isAlive(g, seat)) revert NotAlive();
        emit Said(gameId, g.round, seat, text);
    }

    /// @notice Secret ballot: alive players vote an encrypted seat (any value >= player count abstains).
    function submitDayVote(uint256 gameId, externalEuint8 encryptedTarget, bytes calldata inputProof) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Day);
        uint8 me = _actingSeat(gameId, g);

        euint8 target = FHE.fromExternal(encryptedTarget, inputProof);
        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            euint8 tally = FHE.add(_tally[gameId][s], FHE.asEuint8(FHE.eq(target, s)));
            FHE.allowThis(tally);
            _tally[gameId][s] = tally;
        }

        g.actedMask |= uint8(1) << me;
        emit DayVoteSubmitted(gameId, g.round, me);
    }

    /// @notice Close the vote. The encrypted tally is reduced to "banished seat (none on a tie) + role".
    function closeDay(uint256 gameId) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Day);
        _expectPhaseOver(g);

        euint8 best = FHE.asEuint8(0);
        euint8 idx = FHE.asEuint8(NO_SEAT);
        ebool tie = FHE.asEbool(false);
        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            euint8 t = _tally[gameId][s];
            ebool higher = FHE.gt(t, best);
            tie = FHE.select(higher, FHE.asEbool(false), FHE.or(tie, FHE.eq(t, best)));
            best = FHE.select(higher, t, best);
            idx = FHE.select(higher, FHE.asEuint8(s), idx);
        }

        euint8 bannedRole = FHE.asEuint8(NO_SEAT);
        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            bannedRole = FHE.select(FHE.eq(idx, s), _role[gameId][s], bannedRole);
        }
        euint8 banished = FHE.select(tie, FHE.asEuint8(NO_SEAT), idx);
        bannedRole = FHE.select(tie, FHE.asEuint8(NO_SEAT), bannedRole);

        _requestReveal(gameId, g, Phase.DayReveal, banished, bannedRole);
    }

    /// @notice Submit the KMS-signed cleartexts of the vote outcome.
    function resolveDay(uint256 gameId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.DayReveal);
        (uint8 seat, uint8 role) = _verifyOutcome(gameId, cleartexts, decryptionProof);
        g.lastBanished = seat;
        _applyOutcome(gameId, g, seat, role, false);
        if (g.phase == Phase.DayReveal) {
            ++g.round;
            _beginNight(gameId, g);
        }
    }

    // ---------------------------------------------------------------------------------------------
    // End of game
    // ---------------------------------------------------------------------------------------------

    /// @notice Verify the public decryption of every role. Makes the whole game auditable and unlocks claims.
    function finalizeGame(uint256 gameId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.FinalReveal);
        uint8 n = g.playerCount;
        if (cleartexts.length != uint256(n) * 32) revert BadCleartexts();
        FHE.checkSignatures(_pending[gameId], cleartexts, decryptionProof);
        delete _pending[gameId];

        uint8[] memory roles = new uint8[](n);
        uint8 winners = 0;
        for (uint8 s = 0; s < n; ++s) {
            uint256 role = uint256(bytes32(cleartexts[uint256(s) * 32:uint256(s) * 32 + 32]));
            if (role > JESTER) revert BadCleartexts();
            roles[s] = uint8(role);
            _revealedRolePlusOne[gameId][s] = uint8(role) + 1;
            if (_isWinner(g, uint8(role))) ++winners;
        }
        g.winnerCount = winners;
        g.phase = Phase.Ended;

        if (g.token != address(0) && winners > 0) _splitPot(gameId, roles, g, winners);

        emit RolesAudited(gameId, roles);
        emit PhaseChanged(gameId, Phase.Ended, g.round, 0);
    }

    /// @notice Winners of a paid game claim an equal share of the encrypted pot (0 if they did not pay in full).
    function claim(uint256 gameId) external {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Ended);
        if (g.token == address(0)) revert NoFee();
        uint8 seat = _seatOf(gameId, msg.sender);
        if (!_isWinner(g, _revealedRolePlusOne[gameId][seat] - 1)) revert NotWinner();
        if (_claimed[gameId][seat]) revert AlreadyClaimed();
        _claimed[gameId][seat] = true;

        euint64 payout = FHE.select(_paid[gameId][seat], _share[gameId], FHE.asEuint64(0));
        FHE.allowTransient(payout, g.token);
        IERC7984(g.token).confidentialTransfer(msg.sender, payout);
        emit Claimed(gameId, msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    function getGame(uint256 gameId) external view returns (Game memory) {
        return _games[gameId];
    }

    function getPlayers(uint256 gameId) external view returns (address[] memory players) {
        Game storage g = _games[gameId];
        players = new address[](g.playerCount);
        for (uint8 s = 0; s < g.playerCount; ++s) players[s] = _seatPlayer[gameId][s];
    }

    /// @notice Seat of `player` or NO_SEAT.
    function seatOf(uint256 gameId, address player) external view returns (uint8) {
        uint8 p = _seatPlusOne[gameId][player];
        return p == 0 ? NO_SEAT : p - 1;
    }

    /// @notice Revealed roles (NO_SEAT = still hidden).
    function getRevealedRoles(uint256 gameId) external view returns (uint8[] memory roles) {
        Game storage g = _games[gameId];
        roles = new uint8[](g.playerCount);
        for (uint8 s = 0; s < g.playerCount; ++s) {
            uint8 r = _revealedRolePlusOne[gameId][s];
            roles[s] = r == 0 ? NO_SEAT : r - 1;
        }
    }

    /// @notice Handles waiting for public decryption, in the order `resolve*` / `finalizeGame` expect.
    function getPendingHandles(uint256 gameId) external view returns (bytes32[] memory) {
        return _pending[gameId];
    }

    /// @notice Encrypted role of a seat (only that seat's player can decrypt it).
    function roleHandle(uint256 gameId, uint8 seat) external view returns (euint8) {
        return _role[gameId][seat];
    }

    /// @notice Encrypted bitmask of fellow Shades (non-zero only for Shades; only that seat can decrypt).
    function shadeMaskHandle(uint256 gameId, uint8 seat) external view returns (euint8) {
        return _shadeMask[gameId][seat];
    }

    /// @notice Encrypted Oracle insight for a night (true only if the Oracle inspected a Shade).
    function insightHandle(uint256 gameId, uint16 round, uint8 seat) external view returns (ebool) {
        return _insight[gameId][round][seat];
    }

    /// @notice After the game, anyone can post the KMS-signed night log; the contract verifies and records it.
    function verifyNightLog(uint256 gameId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Game storage g = _games[gameId];
        if (g.phase != Phase.FinalReveal && g.phase != Phase.Ended) revert WrongPhase(Phase.Ended, g.phase);
        if (nightLogVerified[gameId]) revert AlreadyVerified();
        uint16[] memory keys = _nightLogKeys[gameId];
        if (cleartexts.length != keys.length * 32) revert BadCleartexts();
        // A game nobody acted in at night has nothing to decrypt; its (empty) log is recorded as is.
        if (keys.length > 0) FHE.checkSignatures(_nightLogHandles[gameId], cleartexts, decryptionProof);
        nightLogVerified[gameId] = true;

        uint8[] memory targets = new uint8[](keys.length);
        for (uint256 i = 0; i < keys.length; ++i) {
            targets[i] = uint8(uint256(bytes32(cleartexts[i * 32:i * 32 + 32])));
        }
        emit NightLogVerified(gameId, keys, targets);
    }

    /// @notice Night log entries ((round << 8) | seat) and their handles (public once the game is over).
    function getNightLog(uint256 gameId) external view returns (uint16[] memory keys, bytes32[] memory handles) {
        return (_nightLogKeys[gameId], _nightLogHandles[gameId]);
    }

    /// @notice Encrypted private notice for a player's night action (NOTICE_* codes; only that player can decrypt).
    function noticeHandle(uint256 gameId, uint16 round, uint8 seat) external view returns (euint8) {
        return _notice[gameId][round][seat];
    }

    function paidHandle(uint256 gameId, uint8 seat) external view returns (ebool) {
        return _paid[gameId][seat];
    }

    function hasClaimed(uint256 gameId, uint8 seat) external view returns (bool) {
        return _claimed[gameId][seat];
    }

    // ---------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------

    function _seat(uint256 gameId, address player) private returns (uint8 seat) {
        Game storage g = _games[gameId];
        _expectPhase(g, Phase.Lobby);
        if (_seatPlusOne[gameId][player] != 0) revert AlreadyJoined();
        if (g.playerCount > g.maxPlayers - 1) revert LobbyFull();
        seat = g.playerCount;
        ++g.playerCount;
        _seatPlayer[gameId][seat] = player;
        _seatPlusOne[gameId][player] = seat + 1;
        emit PlayerJoined(gameId, player, seat);
    }

    /// @dev Each seat draws a random 32-bit key (low 3 bits = seat index, so keys are distinct);
    /// rank[s] = number of seats with a smaller key. Each pair is compared once.
    function _drawRanks(uint8 n) private returns (euint8[] memory ranks) {
        euint32[] memory keys = new euint32[](n);
        ranks = new euint8[](n);
        for (uint8 s = 0; s < n; ++s) {
            keys[s] = FHE.or(FHE.shl(FHE.randEuint32(), uint8(3)), uint32(s));
            ranks[s] = FHE.asEuint8(0);
        }
        for (uint8 s = 1; s < n; ++s) {
            for (uint8 o = 0; o < s; ++o) {
                ebool oBelow = FHE.lt(keys[o], keys[s]);
                ranks[s] = FHE.add(ranks[s], FHE.asEuint8(oBelow));
                ranks[o] = FHE.add(ranks[o], FHE.asEuint8(FHE.not(oBelow)));
            }
        }
    }

    /// @dev rank < shades -> Shade, then Oracle, Warden, (Jester), Villager.
    function _roleForRank(euint8 rank, uint8 shades, bool withJester) private returns (euint8 role, ebool shade) {
        shade = FHE.lt(rank, shades);
        euint8 commoner =
            withJester
                ? FHE.select(FHE.eq(rank, shades + 2), FHE.asEuint8(JESTER), FHE.asEuint8(VILLAGER))
                : FHE.asEuint8(VILLAGER);
        role = FHE.select(
            shade,
            FHE.asEuint8(SHADE),
            FHE.select(
                FHE.eq(rank, shades),
                FHE.asEuint8(ORACLE),
                FHE.select(FHE.eq(rank, shades + 1), FHE.asEuint8(WARDEN), commoner)
            )
        );
    }

    /// @dev Keeps the encrypted target for the end-of-game replay and gives the player a private notice
    /// (NOTICE_SHIELD_VOID only for a Warden repeating last night's shield; everyone else gets NOTICE_OK).
    function _logNightAction(uint256 gameId, uint16 round, uint8 me, euint8 target, ebool voidShield) private {
        FHE.allowThis(target);
        FHE.allow(target, msg.sender);
        _nightAction[gameId][round][me] = target;
        _nightLogKeys[gameId].push((uint16(round) << 8) | me);

        euint8 notice = FHE.select(voidShield, FHE.asEuint8(NOTICE_SHIELD_VOID), FHE.asEuint8(NOTICE_OK));
        FHE.allowThis(notice);
        FHE.allow(notice, msg.sender);
        _notice[gameId][round][me] = notice;
    }

    /// @dev The pot goes to the winners who paid in full. Who paid is encrypted, so their number is too, and FHE
    /// only divides by plaintext: the share is pot / k for the k that equals that encrypted count (k <= winners).
    function _splitPot(uint256 gameId, uint8[] memory roles, Game storage g, uint8 winners) private {
        euint8 paidWinners = FHE.asEuint8(0);
        for (uint8 s = 0; s < roles.length; ++s) {
            if (_isWinner(g, roles[s])) paidWinners = FHE.add(paidWinners, FHE.asEuint8(_paid[gameId][s]));
        }
        euint64 pot = _pot[gameId];
        euint64 share = FHE.asEuint64(0);
        for (uint8 k = 1; k < winners + 1; ++k) {
            share = FHE.select(FHE.eq(paidWinners, k), k == 1 ? pot : FHE.div(pot, uint64(k)), share);
        }
        FHE.allowThis(share);
        _share[gameId] = share;
    }

    function _beginNight(uint256 gameId, Game storage g) private {
        if (g.round == 0) {
            g.round = 1;
            euint8 none = FHE.asEuint8(NO_SEAT);
            FHE.allowThis(none);
            _lastGuard[gameId] = none;
        } else {
            // Last night's effective shield becomes the seat that cannot be shielded tonight.
            _lastGuard[gameId] = _nextGuard[gameId];
        }
        euint8 unset = FHE.asEuint8(NO_SEAT);
        FHE.allowThis(unset);
        _nextGuard[gameId] = unset;
        _resetTallies(gameId, g, true);
        g.phase = Phase.Night;
        g.deadline = uint64(block.timestamp) + g.nightSeconds;
        emit PhaseChanged(gameId, Phase.Night, g.round, g.deadline);
    }

    function _beginDay(uint256 gameId, Game storage g) private {
        _resetTallies(gameId, g, false);
        g.phase = Phase.Day;
        g.deadline = uint64(block.timestamp) + g.daySeconds;
        emit PhaseChanged(gameId, Phase.Day, g.round, g.deadline);
    }

    function _resetTallies(uint256 gameId, Game storage g, bool night) private {
        g.actedMask = 0;
        for (uint8 s = 0; s < g.playerCount; ++s) {
            if (!_isAlive(g, s)) continue;
            euint8 zero = FHE.asEuint8(0);
            FHE.allowThis(zero);
            _tally[gameId][s] = zero;
            if (night) {
                ebool no = FHE.asEbool(false);
                FHE.allowThis(no);
                _guarded[gameId][s] = no;
            }
        }
    }

    function _requestReveal(uint256 gameId, Game storage g, Phase next, euint8 seat, euint8 role) private {
        FHE.makePubliclyDecryptable(seat);
        FHE.makePubliclyDecryptable(role);
        bytes32[] storage pending = _pending[gameId];
        delete _pending[gameId];
        pending.push(euint8.unwrap(seat));
        pending.push(euint8.unwrap(role));
        g.phase = next;
        g.deadline = 0;
        emit PhaseChanged(gameId, next, g.round, 0);
        emit RevealRequested(gameId, next, pending);
    }

    function _verifyOutcome(
        uint256 gameId,
        bytes calldata cleartexts,
        bytes calldata decryptionProof
    ) private returns (uint8 seat, uint8 role) {
        FHE.checkSignatures(_pending[gameId], cleartexts, decryptionProof);
        delete _pending[gameId];
        (seat, role) = abi.decode(cleartexts, (uint8, uint8));
    }

    function _applyOutcome(uint256 gameId, Game storage g, uint8 seat, uint8 role, bool atNight) private {
        if (seat == NO_SEAT) {
            emit NobodyDied(gameId, g.round, atNight);
            return;
        }
        g.aliveMask &= ~(uint8(1) << seat);
        _revealedRolePlusOne[gameId][seat] = role + 1;
        if (role == SHADE) ++g.deadShades;
        emit PlayerDied(gameId, g.round, seat, role, atNight);
        // The Jester wins by being banished; the game goes on for the village and the Shades.
        if (!atNight && role == JESTER) {
            g.jesterWon = true;
            emit JesterWon(gameId, g.round, seat);
        }

        uint8 aliveShades = g.shadeCount - g.deadShades;
        uint8 alive = _popcount(g.aliveMask);
        if (aliveShades == 0) _endGame(gameId, g, Team.Village);
        else if (aliveShades + 1 > alive - aliveShades) _endGame(gameId, g, Team.Shades);
    }

    function _endGame(uint256 gameId, Game storage g, Team winner) private {
        g.winner = winner;
        bytes32[] storage pending = _pending[gameId];
        delete _pending[gameId];
        for (uint8 s = 0; s < g.playerCount; ++s) {
            euint8 role = _role[gameId][s];
            FHE.makePubliclyDecryptable(role);
            pending.push(euint8.unwrap(role));
        }
        // The game is over: every night action may now be decrypted by anyone for the replay.
        uint16[] storage keys = _nightLogKeys[gameId];
        bytes32[] storage log = _nightLogHandles[gameId];
        for (uint256 i = 0; i < keys.length; ++i) {
            euint8 action = _nightAction[gameId][uint16(keys[i] >> 8)][uint8(keys[i])];
            FHE.makePubliclyDecryptable(action);
            log.push(euint8.unwrap(action));
        }
        g.phase = Phase.FinalReveal;
        g.deadline = 0;
        emit GameEnded(gameId, winner);
        emit PhaseChanged(gameId, Phase.FinalReveal, g.round, 0);
        emit RevealRequested(gameId, Phase.FinalReveal, pending);
    }

    function _actingSeat(uint256 gameId, Game storage g) private view returns (uint8 seat) {
        seat = _seatOf(gameId, msg.sender);
        if (!_isAlive(g, seat)) revert NotAlive();
        if (g.actedMask & (uint8(1) << seat) != 0) revert AlreadyActed();
        if (block.timestamp > g.deadline) revert PhaseExpired();
    }

    function _expectPhaseOver(Game storage g) private view {
        if (g.actedMask != g.aliveMask && block.timestamp < g.deadline) revert PhaseNotOver();
    }

    function _expectPhase(Game storage g, Phase expected) private view {
        if (g.phase != expected) revert WrongPhase(expected, g.phase);
    }

    function _seatOf(uint256 gameId, address player) private view returns (uint8) {
        uint8 p = _seatPlusOne[gameId][player];
        if (p == 0) revert NotPlayer();
        return p - 1;
    }

    function _isAlive(Game storage g, uint8 seat) private view returns (bool) {
        return g.aliveMask & (uint8(1) << seat) != 0;
    }

    function _teamOf(uint8 role) private pure returns (Team) {
        if (role == JESTER) return Team.None;
        return role == SHADE ? Team.Shades : Team.Village;
    }

    /// @dev Winners: the winning team, plus the Jester if they were banished.
    function _isWinner(Game storage g, uint8 role) private view returns (bool) {
        return _teamOf(role) == g.winner || (role == JESTER && g.jesterWon);
    }

    function _popcount(uint8 x) private pure returns (uint8 c) {
        while (x != 0) {
            c += x & 1;
            x >>= 1;
        }
    }
}
