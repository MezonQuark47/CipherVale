import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  // The game only accepts stakes in this token, so the token is deployed (or reused) first.
  const token = await deploy("ValeToken", { from: deployer, log: true });
  const game = await deploy("Ciphervale", { from: deployer, args: [token.address], log: true });

  console.log(`Ciphervale: ${game.address}`);
  console.log(`ValeToken:  ${token.address}`);
};
export default func;
func.id = "deploy_ciphervale";
func.tags = ["Ciphervale"];
