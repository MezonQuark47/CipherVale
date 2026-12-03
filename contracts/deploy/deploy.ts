import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const game = await deploy("Ciphervale", { from: deployer, log: true });
  const token = await deploy("ValeToken", { from: deployer, log: true });

  console.log(`Ciphervale: ${game.address}`);
  console.log(`ValeToken:  ${token.address}`);
};
export default func;
func.id = "deploy_ciphervale";
func.tags = ["Ciphervale"];
