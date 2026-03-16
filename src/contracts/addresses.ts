export interface NetworkAddresses {
  identityRegistry: string;
  reputationRegistry: string;
  validationRegistry: string;
}

export const ADDRESSES: Record<string, NetworkAddresses> = {
  "base-sepolia": {
    identityRegistry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
    reputationRegistry: "0x8004B663056A597Dffe9eCcC1965A193B7388713",
    validationRegistry: "0xb3351FE3Bd989eD5ea7Ac7E258b2cB832a1433f2",
  },
  hardhat: {
    identityRegistry: "0x0000000000000000000000000000000000000000",
    reputationRegistry: "0x0000000000000000000000000000000000000000",
    validationRegistry: "0x0000000000000000000000000000000000000000",
  },
};
