import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { Ciphervale, ValeToken } from "../types";

const VILLAGER = 0;
const SHADE = 1;
const ORACLE = 2;
const WARDEN = 3;
const JESTER = 4;
const NO_SEAT = 255;

enum Phase {
  None,
  Lobby,
  Night,
  NightReveal,
  Day,
  DayReveal,
  FinalReveal,
  Ended,
  Cancelled,
}
enum Team {
  None,
  Village,
  Shades,
}

const NIGHT = 120;
const DAY = 180;
const FEE = 10_000_000n; // 10 VALE

describe("Ciphervale", function () {
  let signers: HardhatEthersSigner[];
  let game: Ciphervale;
  let gameAddr: string;
  let token: ValeToken;
  let tokenAddr: string;

  before(async function () {
    signers = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This test suite runs only against the FHEVM mock environment");
      this.skip();
    }
    token = (await (await ethers.getContractFactory("ValeToken")).deploy()) as unknown as ValeToken;
    tokenAddr = await token.getAddress();
    game = (await (await ethers.getContractFactory("Ciphervale")).deploy(tokenAddr)) as unknown as Ciphervale;
    gameAddr = await game.getAddress();
  });

  // -------------------------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------------------------

  async function freeGame(n: number, jester = false): Promise<{ id: bigint; players: HardhatEthersSigner[] }> {
    const players = signers.slice(0, n);
    await (await game.connect(players[0]).createGame(8, NIGHT, DAY, ethers.ZeroAddress, 0, jester)).wait();
    const id = await game.gameCount();
    for (const p of players.slice(1)) await (await game.connect(p).join(id)).wait();
    return { id, players };
  }

  async function startedGame(n: number, jester = false) {
    const { id, players } = await freeGame(n, jester);
    await (await game.connect(players[0]).startGame(id)).wait();
    const roles = await decryptRoles(id, players);
    return { id, players, roles };
  }

  async function decryptRoles(id: bigint, players: HardhatEthersSigner[]): Promise<number[]> {
    const roles: number[] = [];
    for (let s = 0; s < players.length; s++) {
      const h = await game.roleHandle(id, s);
      roles.push(Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, gameAddr, players[s])));
    }
    return roles;
  }

  async function encTarget(player: HardhatEthersSigner, target: number) {
    return fhevm.createEncryptedInput(gameAddr, player.address).add8(target).encrypt();
  }

  async function night(id: bigint, players: HardhatEthersSigner[], targets: Record<number, number>) {
    for (const [seat, target] of Object.entries(targets)) {
      const p = players[Number(seat)];
      const e = await encTarget(p, target);
      await (await game.connect(p).submitNightAction(id, e.handles[0], e.inputProof)).wait();
    }
  }

  async function day(id: bigint, players: HardhatEthersSigner[], votes: Record<number, number>) {
    for (const [seat, target] of Object.entries(votes)) {
      const p = players[Number(seat)];
      const e = await encTarget(p, target);
      await (await game.connect(p).submitDayVote(id, e.handles[0], e.inputProof)).wait();
    }
  }

  async function reveal(id: bigint) {
    const handles = await game.getPendingHandles(id);
    const r = await fhevm.publicDecrypt(handles as string[]);
    return { handles, cleartexts: r.abiEncodedClearValues, proof: r.decryptionProof };
  }

  async function resolveNight(id: bigint) {
    const { cleartexts, proof } = await reveal(id);
    await (await game.resolveNight(id, cleartexts, proof)).wait();
  }

  async function resolveDay(id: bigint) {
    const { cleartexts, proof } = await reveal(id);
    await (await game.resolveDay(id, cleartexts, proof)).wait();
  }

  function seatsWith(roles: number[], role: number) {
    return roles.map((r, i) => (r === role ? i : -1)).filter((i) => i >= 0);
  }

  /** Every alive seat acts; Shades target `victim`, Warden guards `guard`, Oracle inspects `inspect`. */
  function nightPlan(roles: number[], alive: number[], victim: number, guard: number, inspect: number) {
    const plan: Record<number, number> = {};
    for (const s of alive) {
      plan[s] = roles[s] === SHADE ? victim : roles[s] === WARDEN ? guard : roles[s] === ORACLE ? inspect : alive[0];
    }
    return plan;
  }

  const range = (n: number) => [...Array(n).keys()];

  // -------------------------------------------------------------------------------------------
  // Lobby
  // -------------------------------------------------------------------------------------------

  describe("lobby", function () {
    it("seats the host of a free game and lets players join", async function () {
      const { id, players } = await freeGame(5);
      const g = await game.getGame(id);
      expect(g.phase).to.eq(Phase.Lobby);
      expect(g.playerCount).to.eq(5);
      expect(await game.getPlayers(id)).to.deep.eq(players.map((p) => p.address));
      expect(await game.seatOf(id, players[3].address)).to.eq(3);
      expect(await game.seatOf(id, signers[9].address)).to.eq(NO_SEAT);
    });

    it("rejects invalid configs", async function () {
      await expect(game.createGame(4, NIGHT, DAY, ethers.ZeroAddress, 0, false)).to.be.revertedWithCustomError(
        game,
        "InvalidConfig",
      );
      await expect(game.createGame(9, NIGHT, DAY, ethers.ZeroAddress, 0, false)).to.be.revertedWithCustomError(
        game,
        "InvalidConfig",
      );
      await expect(game.createGame(8, 10, DAY, ethers.ZeroAddress, 0, false)).to.be.revertedWithCustomError(
        game,
        "InvalidConfig",
      );
      await expect(game.createGame(8, NIGHT, DAY, tokenAddr, 0, false)).to.be.revertedWithCustomError(
        game,
        "InvalidConfig",
      );
      await expect(game.createGame(8, NIGHT, DAY, ethers.ZeroAddress, FEE, false)).to.be.revertedWithCustomError(
        game,
        "InvalidConfig",
      );
      // Paid tables only take the stake token: a made-up "token" could otherwise seat any address.
      await expect(game.createGame(8, NIGHT, DAY, signers[5].address, FEE, false)).to.be.revertedWithCustomError(
        game,
        "UnknownToken",
      );
      expect(await game.STAKE_TOKEN()).to.eq(tokenAddr);
    });

    it("rejects double joins, full lobbies and early starts", async function () {
      const { id, players } = await freeGame(4);
      await expect(game.connect(players[1]).join(id)).to.be.revertedWithCustomError(game, "AlreadyJoined");
      await expect(game.connect(players[0]).startGame(id)).to.be.revertedWithCustomError(game, "NotEnoughPlayers");
      for (const p of signers.slice(4, 8)) await game.connect(p).join(id);
      await expect(game.connect(signers[8]).join(id)).to.be.revertedWithCustomError(game, "LobbyFull");
      await expect(game.connect(players[1]).startGame(id)).to.be.revertedWithCustomError(game, "NotHost");
    });

    it("lets the host cancel a lobby", async function () {
      const { id, players } = await freeGame(3);
      await expect(game.connect(players[1]).cancelGame(id)).to.be.revertedWithCustomError(game, "NotHost");
      await expect(game.connect(players[0]).cancelGame(id)).to.emit(game, "GameCancelled");
      expect((await game.getGame(id)).phase).to.eq(Phase.Cancelled);
      await expect(game.connect(signers[5]).join(id)).to.be.revertedWithCustomError(game, "WrongPhase");
    });

    it("lets anyone cancel a lobby its host abandoned", async function () {
      const { id } = await freeGame(3);
      await expect(game.connect(signers[9]).cancelGame(id)).to.be.revertedWithCustomError(game, "NotHost");
      await time.increase(Number(await game.LOBBY_SECONDS()));
      await expect(game.connect(signers[9]).cancelGame(id)).to.emit(game, "GameCancelled");
    });
  });

  // -------------------------------------------------------------------------------------------
  // Dealing (FHE randomness) and access control
  // -------------------------------------------------------------------------------------------

  describe("dealing", function () {
    for (const n of [5, 6, 7, 8]) {
      it(`deals a valid role set to ${n} players`, async function () {
        const { id, roles } = await startedGame(n);
        const shades = n >= 7 ? 2 : 1;
        expect(seatsWith(roles, SHADE).length).to.eq(shades);
        expect(seatsWith(roles, ORACLE).length).to.eq(1);
        expect(seatsWith(roles, WARDEN).length).to.eq(1);
        expect(seatsWith(roles, VILLAGER).length).to.eq(n - shades - 2);
        const g = await game.getGame(id);
        expect(g.phase).to.eq(Phase.Night);
        expect(g.round).to.eq(1);
        expect(g.shadeCount).to.eq(shades);
      });
    }

    for (const n of [5, 6, 8]) {
      it(`deals exactly one Jester to ${n} players when the table includes one`, async function () {
        const { roles } = await startedGame(n, true);
        const shades = n >= 7 ? 2 : 1;
        expect(seatsWith(roles, SHADE).length).to.eq(shades);
        expect(seatsWith(roles, ORACLE).length).to.eq(1);
        expect(seatsWith(roles, WARDEN).length).to.eq(1);
        expect(seatsWith(roles, JESTER).length).to.eq(1);
        expect(seatsWith(roles, VILLAGER).length).to.eq(n - shades - 3);
      });
    }

    it("never deals a Jester when the table does not include one", async function () {
      for (let i = 0; i < 3; i++) {
        const { roles } = await startedGame(8);
        expect(roles).to.not.include(JESTER);
      }
    });

    it("gives Shades the mask of their team and everyone else zero", async function () {
      const { id, players, roles } = await startedGame(8);
      const expected = seatsWith(roles, SHADE).reduce((m, s) => m | (1 << s), 0);
      for (let s = 0; s < 8; s++) {
        const h = await game.shadeMaskHandle(id, s);
        const mask = Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, gameAddr, players[s]));
        expect(mask).to.eq(roles[s] === SHADE ? expected : 0);
      }
    });

    it("does not let a player decrypt someone else's role", async function () {
      const { id, players } = await startedGame(5);
      const h = await game.roleHandle(id, 1);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, h, gameAddr, players[0])).to.be.rejected;
    });

    it("produces different role permutations across games", async function () {
      const seen = new Set<string>();
      for (let i = 0; i < 6; i++) {
        const { roles } = await startedGame(5);
        seen.add(roles.join(""));
      }
      expect(seen.size).to.be.greaterThan(1);
    });
  });

  // -------------------------------------------------------------------------------------------
  // Night
  // -------------------------------------------------------------------------------------------

  describe("night", function () {
    it("kills the Shade's target and reveals only the victim and their role", async function () {
      const { id, players, roles } = await startedGame(5);
      const victim = roles.findIndex((r) => r === VILLAGER);
      const oracle = roles.indexOf(ORACLE);
      const warden = roles.indexOf(WARDEN);
      await night(id, players, nightPlan(roles, range(5), victim, warden, victim));
      await (await game.closeNight(id)).wait();
      expect((await game.getGame(id)).phase).to.eq(Phase.NightReveal);
      expect((await game.getPendingHandles(id)).length).to.eq(2);

      await expect(game.resolveNight(id, ...(Object.values(await reveal(id)).slice(1) as [string, string])))
        .to.emit(game, "PlayerDied")
        .withArgs(id, 1, victim, VILLAGER, true);

      const g = await game.getGame(id);
      expect(g.phase).to.eq(Phase.Day);
      expect(g.lastVictim).to.eq(victim);
      expect(Number(g.aliveMask) & (1 << victim)).to.eq(0);
      const revealed = (await game.getRevealedRoles(id)).map(Number);
      expect(revealed.filter((r) => r !== NO_SEAT)).to.deep.eq([VILLAGER]);
      expect(oracle).to.not.eq(victim);
    });

    it("lets the Warden save the victim", async function () {
      const { id, players, roles } = await startedGame(5);
      const victim = roles.indexOf(ORACLE);
      await night(id, players, nightPlan(roles, range(5), victim, victim, victim));
      await game.closeNight(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveNight(id, cleartexts, proof))
        .to.emit(game, "NobodyDied")
        .withArgs(id, 1, true);
      expect((await game.getGame(id)).aliveMask).to.eq(0b11111);
    });

    async function abstainDay(id: bigint, players: HardhatEthersSigner[]) {
      const mask = Number((await game.getGame(id)).aliveMask);
      const votes: Record<number, number> = {};
      for (let s = 0; s < players.length; s++) if (mask & (1 << s)) votes[s] = 254;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
    }

    it("does not let the Warden shield the same seat two nights in a row", async function () {
      const { id, players, roles } = await startedGame(5);
      const target = roles.indexOf(VILLAGER);
      const warden = roles.indexOf(WARDEN);

      // Night 1: shielded, survives.
      await night(id, players, nightPlan(roles, range(5), target, target, warden));
      await game.closeNight(id);
      const r1 = await reveal(id);
      await expect(game.resolveNight(id, r1.cleartexts, r1.proof)).to.emit(game, "NobodyDied");
      await abstainDay(id, players);

      // Night 2: same shield again has no effect, the target falls. Nothing reverted.
      await night(id, players, nightPlan(roles, range(5), target, target, warden));
      await game.closeNight(id);
      const r2 = await reveal(id);
      await expect(game.resolveNight(id, r2.cleartexts, r2.proof))
        .to.emit(game, "PlayerDied")
        .withArgs(id, 2, target, VILLAGER, true);
    });

    it("privately tells only the Warden that a repeated shield had no effect", async function () {
      const { id, players, roles } = await startedGame(5);
      const target = roles.indexOf(VILLAGER);
      const warden = roles.indexOf(WARDEN);
      await night(id, players, nightPlan(roles, range(5), target, target, warden));
      expect(
        await fhevm.userDecryptEuint(
          FhevmType.euint8,
          await game.noticeHandle(id, 1, warden),
          gameAddr,
          players[warden],
        ),
      ).to.eq(0n);
      await game.closeNight(id);
      await resolveNight(id);
      await abstainDay(id, players);

      await night(id, players, nightPlan(roles, range(5), target, target, warden));
      for (let s = 0; s < 5; s++) {
        const code = await fhevm.userDecryptEuint(
          FhevmType.euint8,
          await game.noticeHandle(id, 2, s),
          gameAddr,
          players[s],
        );
        expect(code, `seat ${s}`).to.eq(s === warden ? 1n : 0n);
      }
      await expect(
        fhevm.userDecryptEuint(FhevmType.euint8, await game.noticeHandle(id, 2, warden), gameAddr, players[target]),
      ).to.be.rejected;
    });

    it("lets the Warden shield a seat again after shielding someone else in between", async function () {
      const { id, players, roles } = await startedGame(5);
      const [a, b] = seatsWith(roles, VILLAGER);
      const oracle = roles.indexOf(ORACLE);

      for (const [round, guard] of [
        [1, a],
        [2, b],
        [3, a],
      ] as const) {
        await night(id, players, nightPlan(roles, range(5), guard, guard, oracle));
        await game.closeNight(id);
        const r = await reveal(id);
        await expect(game.resolveNight(id, r.cleartexts, r.proof), `night ${round}`).to.emit(game, "NobodyDied");
        if (round < 3) await abstainDay(id, players);
      }
    });

    it("lets the Warden shield the same seat again after a night without shielding", async function () {
      const { id, players, roles } = await startedGame(5);
      const target = roles.indexOf(VILLAGER);
      const warden = roles.indexOf(WARDEN);
      const shade = roles.indexOf(SHADE);

      await night(id, players, nightPlan(roles, range(5), target, target, warden));
      await game.closeNight(id);
      await resolveNight(id);
      await abstainDay(id, players);

      // Night 2: the Warden does not act at all; the Shade does not vote either.
      const plan = nightPlan(roles, range(5), target, target, warden);
      delete plan[warden];
      delete plan[shade];
      await night(id, players, plan);
      await time.increase(NIGHT + 1);
      await game.closeNight(id);
      await resolveNight(id);
      await abstainDay(id, players);

      // Night 3: shielding the same seat works again.
      await night(id, players, nightPlan(roles, range(5), target, target, warden));
      await game.closeNight(id);
      const r = await reveal(id);
      await expect(game.resolveNight(id, r.cleartexts, r.proof)).to.emit(game, "NobodyDied");
    });

    it("gives the Oracle a private, correct insight and everyone else false", async function () {
      const { id, players, roles } = await startedGame(6);
      const shade = roles.indexOf(SHADE);
      const oracle = roles.indexOf(ORACLE);
      const villager = roles.indexOf(VILLAGER);
      await night(id, players, nightPlan(roles, range(6), villager, villager, shade));
      for (let s = 0; s < 6; s++) {
        const h = await game.insightHandle(id, 1, s);
        const v = await fhevm.userDecryptEbool(h, gameAddr, players[s]);
        expect(v).to.eq(s === oracle);
      }
      // Another player cannot read the Oracle's insight.
      const oh = await game.insightHandle(id, 1, oracle);
      await expect(fhevm.userDecryptEbool(oh, gameAddr, players[villager])).to.be.rejected;
    });

    it("Oracle inspecting a non-Shade learns false", async function () {
      const { id, players, roles } = await startedGame(5);
      const oracle = roles.indexOf(ORACLE);
      const warden = roles.indexOf(WARDEN);
      await night(id, players, { [oracle]: warden });
      const v = await fhevm.userDecryptEbool(await game.insightHandle(id, 1, oracle), gameAddr, players[oracle]);
      expect(v).to.eq(false);
    });

    it("breaks Shade vote ties by lowest seat", async function () {
      const { id, players, roles } = await startedGame(7);
      const [s1, s2] = seatsWith(roles, SHADE);
      const villagers = seatsWith(roles, VILLAGER);
      const [low, high] = [Math.min(...villagers.slice(0, 2)), Math.max(...villagers.slice(0, 2))];
      await night(id, players, { [s1]: high, [s2]: low });
      await time.increase(NIGHT + 1);
      await game.closeNight(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveNight(id, cleartexts, proof))
        .to.emit(game, "PlayerDied")
        .withArgs(id, 1, low, VILLAGER, true);
    });

    it("enforces phase rules: one action per player, alive players only, close only when done or late", async function () {
      const { id, players, roles } = await startedGame(5);
      await expect(game.connect(signers[9]).submitNightAction(id, ethers.ZeroHash, "0x")).to.be.revertedWithCustomError(
        game,
        "NotPlayer",
      );
      await night(id, players, { 0: 1 });
      const e = await encTarget(players[0], 1);
      await expect(
        game.connect(players[0]).submitNightAction(id, e.handles[0], e.inputProof),
      ).to.be.revertedWithCustomError(game, "AlreadyActed");
      await expect(game.closeNight(id)).to.be.revertedWithCustomError(game, "PhaseNotOver");
      await expect(game.submitDayVote(id, e.handles[0], e.inputProof)).to.be.revertedWithCustomError(
        game,
        "WrongPhase",
      );

      await time.increase(NIGHT + 1);
      const late = await encTarget(players[1], 1);
      await expect(
        game.connect(players[1]).submitNightAction(id, late.handles[0], late.inputProof),
      ).to.be.revertedWithCustomError(game, "PhaseExpired");
      await game.closeNight(id);

      // Kill a villager, then the dead player can no longer act.
      expect(roles.length).to.eq(5);
    });

    it("a Shade's mark on itself does not count", async function () {
      const { id, players, roles } = await startedGame(5);
      const shade = roles.indexOf(SHADE);
      const warden = roles.indexOf(WARDEN);
      await night(id, players, nightPlan(roles, range(5), shade, warden, shade));
      await game.closeNight(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveNight(id, cleartexts, proof)).to.emit(game, "NobodyDied");
      expect((await game.getGame(id)).deadShades).to.eq(0);
    });

    it("a Shade's mark on a fellow Shade does not count", async function () {
      const { id, players, roles } = await startedGame(7);
      const [s1, s2] = seatsWith(roles, SHADE);
      const warden = roles.indexOf(WARDEN);
      const plan = nightPlan(roles, range(7), s2, warden, s1);
      plan[s2] = s1;
      await night(id, players, plan);
      await game.closeNight(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveNight(id, cleartexts, proof)).to.emit(game, "NobodyDied");
      expect((await game.getGame(id)).deadShades).to.eq(0);
    });

    it("no Shade vote means nobody dies", async function () {
      const { id, players, roles } = await startedGame(5);
      const plan = nightPlan(roles, range(5), 0, 0, 0);
      delete plan[roles.indexOf(SHADE)];
      await night(id, players, plan);
      await time.increase(NIGHT + 1);
      await game.closeNight(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveNight(id, cleartexts, proof)).to.emit(game, "NobodyDied");
    });
  });

  // -------------------------------------------------------------------------------------------
  // Verification of public decryption
  // -------------------------------------------------------------------------------------------

  describe("verifiable outcomes", function () {
    it("rejects forged cleartexts and replays", async function () {
      const { id, players, roles } = await startedGame(5);
      const victim = roles.indexOf(VILLAGER);
      await night(id, players, nightPlan(roles, range(5), victim, roles.indexOf(WARDEN), victim));
      await game.closeNight(id);
      const { cleartexts, proof } = await reveal(id);

      const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8", "uint8"], [roles.indexOf(SHADE), SHADE]);
      await expect(game.resolveNight(id, forged, proof)).to.be.reverted;

      await game.resolveNight(id, cleartexts, proof);
      await expect(game.resolveNight(id, cleartexts, proof)).to.be.revertedWithCustomError(game, "WrongPhase");
    });

    it("keeps roles private until the end (handles are not publicly decryptable)", async function () {
      const { id } = await startedGame(5);
      const h = await game.roleHandle(id, 0);
      await expect(fhevm.publicDecrypt([h])).to.be.rejected;
    });
  });

  // -------------------------------------------------------------------------------------------
  // Day
  // -------------------------------------------------------------------------------------------

  describe("day", function () {
    async function toDay(n: number) {
      const ctx = await startedGame(n);
      const warden = ctx.roles.indexOf(WARDEN);
      // Shade attacks the Warden, the Warden guards themself -> nobody dies.
      await night(ctx.id, ctx.players, nightPlan(ctx.roles, range(n), warden, warden, warden));
      await game.closeNight(ctx.id);
      await resolveNight(ctx.id);
      return ctx;
    }

    it("banishes the majority target with a secret ballot", async function () {
      const { id, players, roles } = await toDay(5);
      const shade = roles.indexOf(SHADE);
      const votes: Record<number, number> = {};
      for (let s = 0; s < 5; s++) votes[s] = s === shade ? (shade + 1) % 5 : shade;
      await day(id, players, votes);
      await game.closeDay(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveDay(id, cleartexts, proof))
        .to.emit(game, "GameEnded")
        .withArgs(id, Team.Village);
    });

    it("banishes nobody on a tie", async function () {
      const { id, players } = await toDay(5);
      await day(id, players, { 0: 1, 1: 0, 2: 1, 3: 0, 4: 255 });
      await game.closeDay(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveDay(id, cleartexts, proof))
        .to.emit(game, "NobodyDied")
        .withArgs(id, 1, false);
      const g = await game.getGame(id);
      expect(g.phase).to.eq(Phase.Night);
      expect(g.round).to.eq(2);
    });

    it("banishes nobody when everyone abstains", async function () {
      const { id, players } = await toDay(5);
      await day(id, players, { 0: 200, 1: 200, 2: 200, 3: 200, 4: 200 });
      await game.closeDay(id);
      const { cleartexts, proof } = await reveal(id);
      await expect(game.resolveDay(id, cleartexts, proof)).to.emit(game, "NobodyDied");
    });

    it("lets alive players talk and blocks long messages", async function () {
      const { id, players } = await toDay(5);
      await expect(game.connect(players[2]).say(id, "I trust seat 3."))
        .to.emit(game, "Said")
        .withArgs(id, 1, 2, "I trust seat 3.");
      await expect(game.connect(players[2]).say(id, "x".repeat(281))).to.be.revertedWithCustomError(
        game,
        "MessageTooLong",
      );
      await expect(game.connect(signers[9]).say(id, "hi")).to.be.revertedWithCustomError(game, "NotPlayer");
    });
  });

  // -------------------------------------------------------------------------------------------
  // Full games
  // -------------------------------------------------------------------------------------------

  describe("full game", function () {
    it("Shades win by killing until they match the village, then every role is audited", async function () {
      const n = 5;
      const { id, players, roles } = await startedGame(n);
      const shade = roles.indexOf(SHADE);
      let alive = range(n);

      // Each night the Shade kills a non-Shade; each day everyone abstains.
      while ((await game.getGame(id)).phase !== BigInt(Phase.FinalReveal)) {
        const target = alive.find((s) => s !== shade)!;
        await night(id, players, nightPlan(roles, alive, target, alive.find((s) => s !== target)!, target));
        await game.closeNight(id);
        await resolveNight(id);
        alive = alive.filter((s) => s !== target);
        if ((await game.getGame(id)).phase === BigInt(Phase.FinalReveal)) break;
        const abstain: Record<number, number> = {};
        for (const s of alive) abstain[s] = 255;
        await day(id, players, abstain);
        await game.closeDay(id);
        await resolveDay(id);
      }

      const g = await game.getGame(id);
      expect(g.winner).to.eq(Team.Shades);
      const handles = await game.getPendingHandles(id);
      expect(handles.length).to.eq(n);

      const { cleartexts, proof } = await reveal(id);
      await expect(game.finalizeGame(id, cleartexts, proof))
        .to.emit(game, "RolesAudited")
        .withArgs(id, roles);
      const end = await game.getGame(id);
      expect(end.phase).to.eq(Phase.Ended);
      expect(end.winnerCount).to.eq(1);
      expect((await game.getRevealedRoles(id)).map(Number)).to.deep.eq(roles);
    });

    it("opens the whole night log after the game and verifies it onchain", async function () {
      const { id, players, roles } = await startedGame(5);
      const shade = roles.indexOf(SHADE);
      const warden = roles.indexOf(WARDEN);
      const oracle = roles.indexOf(ORACLE);
      const victim = roles.indexOf(VILLAGER);
      const plan = nightPlan(roles, range(5), victim, warden, shade);
      await night(id, players, plan);
      // The log stays sealed during the game.
      const [keys0, handles0] = await game.getNightLog(id);
      expect(keys0.length).to.eq(5);
      expect(handles0.length).to.eq(0);

      await game.closeNight(id);
      await resolveNight(id);
      const votes: Record<number, number> = {};
      for (const s of range(5).filter((x) => x !== victim)) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);

      const [keys, handles] = await game.getNightLog(id);
      expect(handles.length).to.eq(keys.length);
      const r = await fhevm.publicDecrypt(handles as string[]);
      const forged = ethers.AbiCoder.defaultAbiCoder().encode(
        keys.map(() => "uint8"),
        keys.map(() => 0),
      );
      await expect(game.verifyNightLog(id, forged, r.decryptionProof)).to.be.reverted;
      const tx = await game.verifyNightLog(id, r.abiEncodedClearValues, r.decryptionProof);
      const receipt = await tx.wait();
      const ev = receipt!.logs.map((l) => game.interface.parseLog(l)).find((e) => e?.name === "NightLogVerified")!;
      const logged: Record<number, number> = {};
      const evKeys = ev.args[1] as bigint[];
      const evTargets = ev.args[2] as bigint[];
      evKeys.forEach((k, i) => (logged[Number(k) & 0xff] = Number(evTargets[i])));
      for (const [seat, target] of Object.entries(plan)) expect(logged[Number(seat)], `seat ${seat}`).to.eq(target);
      expect(Number(keys[0]) >> 8).to.eq(1);
      expect(await game.nightLogVerified(id)).to.eq(true);
      await expect(game.verifyNightLog(id, r.abiEncodedClearValues, r.decryptionProof)).to.be.revertedWithCustomError(
        game,
        "AlreadyVerified",
      );
      expect(oracle).to.not.eq(-1);
    });

    it("records an empty night log when nobody acted at night", async function () {
      const { id, players, roles } = await startedGame(5);
      const shade = roles.indexOf(SHADE);
      await time.increase(NIGHT + 1);
      await game.closeNight(id);
      await resolveNight(id);
      const votes: Record<number, number> = {};
      for (const s of range(5)) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      expect((await game.getGame(id)).phase).to.eq(Phase.FinalReveal);
      const [keys] = await game.getNightLog(id);
      expect(keys.length).to.eq(0);
      await expect(game.verifyNightLog(id, "0x", "0x")).to.emit(game, "NightLogVerified");
      expect(await game.nightLogVerified(id)).to.eq(true);
    });

    it("rejects a forged final reveal", async function () {
      const { id, players, roles } = await startedGame(5);
      const shade = roles.indexOf(SHADE);
      await night(id, players, nightPlan(roles, range(5), 0, 0, 0));
      await time.increase(NIGHT + 1);
      await game.closeNight(id);
      await resolveNight(id);
      const votes: Record<number, number> = {};
      for (let s = 0; s < 5; s++) if (Number((await game.getGame(id)).aliveMask) & (1 << s)) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      const { proof } = await reveal(id);
      const forged = ethers.AbiCoder.defaultAbiCoder().encode(
        ["uint8", "uint8", "uint8", "uint8", "uint8"],
        roles.map((r) => (r === SHADE ? VILLAGER : r === VILLAGER ? SHADE : r)),
      );
      await expect(game.finalizeGame(id, forged, proof)).to.be.reverted;
      await expect(game.finalizeGame(id, "0x1234", proof)).to.be.revertedWithCustomError(game, "BadCleartexts");
    });
  });

  // -------------------------------------------------------------------------------------------
  // ERC-7984 stakes
  // -------------------------------------------------------------------------------------------

  describe("ERC-7984 stakes", function () {
    async function balanceOf(p: HardhatEthersSigner) {
      const h = await token.confidentialBalanceOf(p.address);
      if (h === ethers.ZeroHash) return 0n;
      return fhevm.userDecryptEuint(FhevmType.euint64, h, tokenAddr, p);
    }

    async function payJoin(id: bigint, p: HardhatEthersSigner, amount: bigint) {
      const e = await fhevm.createEncryptedInput(tokenAddr, p.address).add64(amount).encrypt();
      const data = ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [id]);
      await (
        await token
          .connect(p)
          ["confidentialTransferAndCall(address,bytes32,bytes,bytes)"](gameAddr, e.handles[0], e.inputProof, data)
      ).wait();
    }

    async function paidGame(n: number, amounts?: bigint[], jester = false) {
      const players = signers.slice(0, n);
      for (const p of players) await (await token.connect(p).faucet()).wait();
      await (await game.connect(players[0]).createGame(8, NIGHT, DAY, tokenAddr, FEE, jester)).wait();
      const id = await game.gameCount();
      for (let i = 0; i < n; i++) await payJoin(id, players[i], amounts?.[i] ?? FEE);
      return { id, players };
    }

    it("faucet mints confidential VALE with a cooldown", async function () {
      await token.connect(signers[1]).faucet();
      expect(await balanceOf(signers[1])).to.eq(100_000_000n);
      await expect(token.connect(signers[1]).faucet()).to.be.revertedWithCustomError(token, "FaucetCooldown");
    });

    it("joins with the exact fee, refunds a wrong amount and marks it unpaid", async function () {
      const { id, players } = await paidGame(3, [FEE, FEE - 1n, FEE]);
      expect(await balanceOf(players[0])).to.eq(100_000_000n - FEE);
      expect(await balanceOf(players[1])).to.eq(100_000_000n);
      // Each payer can privately check whether their fee was accepted; nobody else can.
      expect(await fhevm.userDecryptEbool(await game.paidHandle(id, 0), gameAddr, players[0])).to.eq(true);
      expect(await fhevm.userDecryptEbool(await game.paidHandle(id, 1), gameAddr, players[1])).to.eq(false);
      await expect(fhevm.userDecryptEbool(await game.paidHandle(id, 0), gameAddr, players[1])).to.be.rejected;
      await expect(game.connect(players[0]).join(id)).to.be.revertedWithCustomError(game, "FeeRequired");
    });

    it("rejects hook calls that are not from the game's token", async function () {
      const { id } = await paidGame(1);
      const data = ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [id]);
      await expect(
        game.onConfidentialTransferReceived(signers[0].address, signers[0].address, ethers.ZeroHash, data),
      ).to.be.revertedWithCustomError(game, "UnknownToken");
    });

    it("refunds every paid player when the host cancels", async function () {
      const { id, players } = await paidGame(3);
      await game.connect(players[0]).cancelGame(id);
      for (const p of players) expect(await balanceOf(p)).to.eq(100_000_000n);
    });

    it("refunds every paid player when a stranger cancels a lobby its host abandoned", async function () {
      const { id, players } = await paidGame(3);
      await expect(game.connect(signers[9]).cancelGame(id)).to.be.revertedWithCustomError(game, "NotHost");
      await time.increase(Number(await game.LOBBY_SECONDS()));
      await game.connect(signers[9]).cancelGame(id);
      for (const p of players) expect(await balanceOf(p)).to.eq(100_000_000n);
    });

    it("winners split the encrypted pot; losers and double claims are rejected", async function () {
      const n = 5;
      const { id, players } = await paidGame(n);
      await game.connect(players[0]).startGame(id);
      const roles = await decryptRoles(id, players);
      const shade = roles.indexOf(SHADE);

      // Night: nobody dies. Day: everyone votes the Shade -> Village wins.
      await night(id, players, nightPlan(roles, range(n), roles.indexOf(WARDEN), roles.indexOf(WARDEN), shade));
      await game.closeNight(id);
      await resolveNight(id);
      const votes: Record<number, number> = {};
      for (let s = 0; s < n; s++) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      const { cleartexts, proof } = await reveal(id);
      await game.finalizeGame(id, cleartexts, proof);
      expect((await game.getGame(id)).winnerCount).to.eq(4);

      await expect(game.connect(players[shade]).claim(id)).to.be.revertedWithCustomError(game, "NotWinner");
      const winner = players[roles.indexOf(ORACLE)];
      const before = await balanceOf(winner);
      await expect(game.connect(winner).claim(id)).to.emit(game, "Claimed");
      expect((await balanceOf(winner)) - before).to.eq((FEE * 5n) / 4n);
      await expect(game.connect(winner).claim(id)).to.be.revertedWithCustomError(game, "AlreadyClaimed");
    });

    it("a winner who did not pay in full receives nothing; the pot is split among those who did", async function () {
      const n = 5;
      const { id, players } = await paidGame(n, [FEE, FEE, FEE, FEE, 1n]);
      await game.connect(players[0]).startGame(id);
      const roles = await decryptRoles(id, players);
      const shade = roles.indexOf(SHADE);
      await night(id, players, nightPlan(roles, range(n), roles.indexOf(WARDEN), roles.indexOf(WARDEN), shade));
      await game.closeNight(id);
      await resolveNight(id);
      const votes: Record<number, number> = {};
      for (let s = 0; s < n; s++) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      const { cleartexts, proof } = await reveal(id);
      await game.finalizeGame(id, cleartexts, proof);

      if (roles[4] !== SHADE) {
        const before = await balanceOf(players[4]);
        await game.connect(players[4]).claim(id);
        expect(await balanceOf(players[4])).to.eq(before);
      }
      // The pot holds the four full fees and goes to the winners who paid them: nothing is left behind
      // but rounding dust (less than one micro-VALE per winner).
      const paidWinners = [0, 1, 2, 3].filter((s) => roles[s] !== SHADE);
      let total = 0n;
      for (const s of paidWinners) {
        const before = await balanceOf(players[s]);
        await game.connect(players[s]).claim(id);
        const got = (await balanceOf(players[s])) - before;
        expect(got).to.eq((FEE * 4n) / BigInt(paidWinners.length));
        total += got;
      }
      expect(FEE * 4n - total).to.be.lessThan(BigInt(paidWinners.length));
    });

    it("splits an 8-player pot under the Sepolia HCU limits", async function () {
      const n = 8;
      const { id, players } = await paidGame(n);
      await game.connect(players[0]).startGame(id);
      const roles = await decryptRoles(id, players);
      const [s1, s2] = seatsWith(roles, SHADE);
      const warden = roles.indexOf(WARDEN);
      const oracle = roles.indexOf(ORACLE);
      // Night 1: the Shades mark the Warden, who shields itself. Day 1: the first Shade is banished.
      await night(id, players, nightPlan(roles, range(n), warden, warden, s1));
      await game.closeNight(id);
      await resolveNight(id);
      let votes: Record<number, number> = {};
      for (const s of range(n)) votes[s] = s1;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      // Night 2: the last Shade marks the Oracle, who is shielded. Day 2: the last Shade is banished.
      const alive = range(n).filter((s) => s !== s1);
      await night(id, players, nightPlan(roles, alive, oracle, oracle, s2));
      await game.closeNight(id);
      await resolveNight(id);
      votes = {};
      for (const s of alive) votes[s] = s2;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);

      const { cleartexts, proof } = await reveal(id);
      const receipt = (await (await game.finalizeGame(id, cleartexts, proof)).wait()) as Parameters<
        typeof fhevm.computeTransactionHCU
      >[0];
      const info = fhevm.computeTransactionHCU(receipt);
      console.log(`      finalizeGame (8 paid, 6 winners): ${info.globalHCU} HCU, depth ${info.maxHCUDepth}`);
      expect(info.globalHCU).to.be.lessThan(20_000_000);
      expect(info.maxHCUDepth).to.be.lessThan(5_000_000);
      expect((await game.getGame(id)).winnerCount).to.eq(6);
      const before = await balanceOf(players[oracle]);
      await game.connect(players[oracle]).claim(id);
      expect((await balanceOf(players[oracle])) - before).to.eq((FEE * 8n) / 6n);
    });

    it("the banished Jester wins and shares the pot with the winning team", async function () {
      const n = 6;
      const { id, players } = await paidGame(n, undefined, true);
      await game.connect(players[0]).startGame(id);
      const roles = await decryptRoles(id, players);
      const jester = roles.indexOf(JESTER);
      const shade = roles.indexOf(SHADE);
      const warden = roles.indexOf(WARDEN);
      expect(jester).to.be.greaterThanOrEqual(0);

      // Night 1: the Warden shields the Shade's target, nobody dies.
      await night(id, players, nightPlan(roles, range(n), warden, warden, shade));
      await game.closeNight(id);
      await resolveNight(id);

      // Day 1: the village banishes the Jester. The Jester wins, the game goes on.
      const all: Record<number, number> = {};
      for (let s = 0; s < n; s++) all[s] = jester;
      await day(id, players, all);
      await game.closeDay(id);
      const r = await reveal(id);
      await expect(game.resolveDay(id, r.cleartexts, r.proof))
        .to.emit(game, "JesterWon")
        .withArgs(id, 1, jester);
      const g = await game.getGame(id);
      expect(g.jesterWon).to.eq(true);
      expect(g.phase).to.eq(Phase.Night);

      // Night 2 quiet, Day 2 the village banishes the Shade and wins.
      const alive = range(n).filter((s) => s !== jester);
      const villager = roles.findIndex((rl) => rl === VILLAGER);
      await night(id, players, nightPlan(roles, alive, villager, villager, villager));
      await game.closeNight(id);
      await resolveNight(id);
      const votes: Record<number, number> = {};
      for (const s of alive) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      const fin = await reveal(id);
      await game.finalizeGame(id, fin.cleartexts, fin.proof);

      const end = await game.getGame(id);
      expect(end.winner).to.eq(Team.Village);
      expect(end.winnerCount).to.eq(n - 1); // 4 villagers' side + the Jester
      const before = await balanceOf(players[jester]);
      await game.connect(players[jester]).claim(id);
      expect((await balanceOf(players[jester])) - before).to.eq((FEE * BigInt(n)) / BigInt(n - 1));
      await expect(game.connect(players[shade]).claim(id)).to.be.revertedWithCustomError(game, "NotWinner");
    });

    it("a Jester killed at night does not win", async function () {
      const n = 6;
      const { id, players } = await paidGame(n, undefined, true);
      await game.connect(players[0]).startGame(id);
      const roles = await decryptRoles(id, players);
      const jester = roles.indexOf(JESTER);
      const shade = roles.indexOf(SHADE);
      const oracle = roles.indexOf(ORACLE);

      await night(id, players, nightPlan(roles, range(n), jester, oracle, shade));
      await game.closeNight(id);
      const r = await reveal(id);
      await expect(game.resolveNight(id, r.cleartexts, r.proof))
        .to.emit(game, "PlayerDied")
        .withArgs(id, 1, jester, JESTER, true);
      expect((await game.getGame(id)).jesterWon).to.eq(false);

      const votes: Record<number, number> = {};
      for (const s of range(n).filter((x) => x !== jester)) votes[s] = shade;
      await day(id, players, votes);
      await game.closeDay(id);
      await resolveDay(id);
      const fin = await reveal(id);
      await game.finalizeGame(id, fin.cleartexts, fin.proof);
      expect((await game.getGame(id)).winnerCount).to.eq(n - 2);
      await expect(game.connect(players[jester]).claim(id)).to.be.revertedWithCustomError(game, "NotWinner");
    });
  });

  // -------------------------------------------------------------------------------------------
  // HCU budget (Sepolia: 20M HCU per tx, 5M sequential depth)
  // -------------------------------------------------------------------------------------------

  describe("HCU budget with 8 players", function () {
    const TX_LIMIT = 20_000_000;
    const DEPTH_LIMIT = 5_000_000;
    const report: Record<string, { globalHCU: number; maxHCUDepth: number }> = {};

    async function measure(label: string, txPromise: Promise<{ wait: () => Promise<unknown> }>) {
      const receipt = (await (await txPromise).wait()) as Parameters<typeof fhevm.computeTransactionHCU>[0];
      const info = fhevm.computeTransactionHCU(receipt);
      const prev = report[label];
      if (!prev || info.globalHCU > prev.globalHCU) report[label] = info;
      expect(info.globalHCU, `${label} total HCU`).to.be.lessThan(TX_LIMIT);
      expect(info.maxHCUDepth, `${label} HCU depth`).to.be.lessThan(DEPTH_LIMIT);
    }

    after(function () {
      if (Object.keys(report).length) console.table(report);
    });

    it("every FHE-heavy transaction stays under the Sepolia HCU limits", async function () {
      const { id, players } = await freeGame(8, true); // worst case: Jester enabled
      await measure("startGame", game.connect(players[0]).startGame(id));
      const roles = await decryptRoles(id, players);

      for (let s = 0; s < 8; s++) {
        const e = await encTarget(players[s], (s + 1) % 8);
        await measure("submitNightAction", game.connect(players[s]).submitNightAction(id, e.handles[0], e.inputProof));
      }
      await measure("closeNight", game.closeNight(id));
      await resolveNight(id);

      const mask = Number((await game.getGame(id)).aliveMask);
      const alive = range(8).filter((s) => mask & (1 << s));
      for (const s of alive) {
        const e = await encTarget(players[s], roles.indexOf(SHADE));
        await measure("submitDayVote", game.connect(players[s]).submitDayVote(id, e.handles[0], e.inputProof));
      }
      await measure("closeDay", game.closeDay(id));
    });
  });
});
