import { task } from "hardhat/config";

task("cv:game", "Print a Ciphervale game")
  .addParam("id", "Game id")
  .setAction(async ({ id }, hre) => {
    const { address } = await hre.deployments.get("Ciphervale");
    const game = await hre.ethers.getContractAt("Ciphervale", address);
    const g = await game.getGame(id);
    console.log({
      host: g.host,
      phase: Number(g.phase),
      round: Number(g.round),
      players: await game.getPlayers(id),
      aliveMask: Number(g.aliveMask).toString(2),
      revealed: (await game.getRevealedRoles(id)).map(Number),
      deadline: new Date(Number(g.deadline) * 1000).toISOString(),
    });
  });
