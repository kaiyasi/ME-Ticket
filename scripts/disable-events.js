import { network } from "hardhat";
const { ethers } = await network.create();
const reg = await ethers.getContractAt("MeTicketRegistry", "0x3D658BA01c168e896832b7b0785D14a43FCf1250");
for (const a of ["0xb46282cd68Bcce742b868C959977eECd3250d088","0x3a2c2e926DFDFe2919aad758FD23f53613849cB2","0x93D4B63733aD4E17E019A50466d8eC20AAC95a94"]) {
  await (await reg.setEvent(a, false)).wait();
  console.log("disabled", a);
}
