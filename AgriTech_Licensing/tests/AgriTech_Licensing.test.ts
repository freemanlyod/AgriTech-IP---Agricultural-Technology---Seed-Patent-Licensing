import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet testing environment
// In real Clarinet setup, this would import from '@hirosystems/clarinet-sdk'
const accounts = {
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  wallet_1: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5',
  wallet_2: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG',
  wallet_3: 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC'
};

// Mock contract interaction functions
class MockContract {
  constructor() {
    this.state = {
      patents: new Map(),
      licenses: new Map(),
      patentIdNonce: 0,
      licenseIdNonce: 0,
      royaltyPool: 0
    };
  }

  registerPatent(params, sender) {
    this.state.patentIdNonce++;
    const patentId = this.state.patentIdNonce;
    
    this.state.patents.set(patentId, {
      owner: sender,
      name: params.name,
      description: params.description,
      category: params.category,
      filingDate: params.filingDate,
      expiryDate: params.filingDate + params.duration,
      licenseFee: params.licenseFee,
      royaltyRate: params.royaltyRate,
      exclusive: params.exclusive,
      active: true,
      metadataUri: params.metadataUri
    });

    return { success: true, value: patentId };
  }

  purchaseLicense(params, sender) {
    const patent = this.state.patents.get(params.patentId);
    
    if (!patent) {
      return { success: false, error: 'Patent not found' };
    }
    
    if (!patent.active) {
      return { success: false, error: 'Patent inactive' };
    }

    this.state.licenseIdNonce++;
    const licenseId = this.state.licenseIdNonce;

    this.state.licenses.set(licenseId, {
      patentId: params.patentId,
      licensee: sender,
      licensor: patent.owner,
      startDate: params.startDate,
      endDate: params.startDate + params.duration,
      feePaid: patent.licenseFee,
      royaltyRate: patent.royaltyRate,
      exclusive: patent.exclusive,
      territory: params.territory,
      active: true
    });

    return { success: true, value: licenseId };
  }

  payRoyalty(params, sender) {
    const license = this.state.licenses.get(params.licenseId);
    
    if (!license) {
      return { success: false, error: 'License not found' };
    }

    if (license.licensee !== sender) {
      return { success: false, error: 'Unauthorized' };
    }

    if (!license.active) {
      return { success: false, error: 'License inactive' };
    }

    const royaltyAmount = Math.floor((params.revenueReported * license.royaltyRate) / 10000);
    this.state.royaltyPool += royaltyAmount;

    return { success: true, value: royaltyAmount };
  }

  getPatent(patentId) {
    return this.state.patents.get(patentId);
  }

  getLicense(licenseId) {
    return this.state.licenses.get(licenseId);
  }

  transferPatent(params, sender) {
    const patent = this.state.patents.get(params.patentId);
    
    if (!patent) {
      return { success: false, error: 'Patent not found' };
    }

    if (patent.owner !== sender) {
      return { success: false, error: 'Unauthorized' };
    }

    patent.owner = params.newOwner;
    this.state.patents.set(params.patentId, patent);

    return { success: true, value: true };
  }

  revokeLicense(licenseId, sender) {
    const license = this.state.licenses.get(licenseId);
    
    if (!license) {
      return { success: false, error: 'License not found' };
    }

    if (license.licensor !== sender) {
      return { success: false, error: 'Unauthorized' };
    }

    license.active = false;
    this.state.licenses.set(licenseId, license);

    return { success: true, value: true };
  }
}

describe('AgriTech IP Licensing Contract Tests', () => {
  let contract;
  
  beforeEach(() => {
    contract = new MockContract();
  });

  describe('Patent Registration', () => {
    it('should successfully register a new patent', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      const oneYearInSeconds = 365 * 24 * 60 * 60;

      const result = contract.registerPatent({
        name: 'Drought-Resistant Corn Seeds',
        description: 'Genetically modified corn seeds with enhanced drought resistance',
        category: 1, // seed category
        filingDate: currentTime,
        duration: oneYearInSeconds,
        licenseFee: 100000,
        royaltyRate: 500, // 5%
        exclusive: false,
        metadataUri: 'ipfs://QmTest123'
      }, accounts.deployer);

      expect(result.success).toBe(true);
      expect(result.value).toBe(1);
      
      const patent = contract.getPatent(1);
      expect(patent.owner).toBe(accounts.deployer);
      expect(patent.name).toBe('Drought-Resistant Corn Seeds');
      expect(patent.active).toBe(true);
    });

    it('should increment patent ID for multiple registrations', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      const result1 = contract.registerPatent({
        name: 'Patent 1',
        description: 'First patent',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 50000,
        royaltyRate: 300,
        exclusive: false,
        metadataUri: 'ipfs://QmTest1'
      }, accounts.deployer);

      const result2 = contract.registerPatent({
        name: 'Patent 2',
        description: 'Second patent',
        category: 2,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 75000,
        royaltyRate: 400,
        exclusive: true,
        metadataUri: 'ipfs://QmTest2'
      }, accounts.wallet_1);

      expect(result1.value).toBe(1);
      expect(result2.value).toBe(2);
    });
  });

  describe('License Purchase', () => {
    it('should allow purchasing a license for an active patent', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      // Register patent first
      contract.registerPatent({
        name: 'Bio-Pesticide Formula',
        description: 'Organic pesticide formulation',
        category: 2,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 50000,
        royaltyRate: 500,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      // Purchase license
      const result = contract.purchaseLicense({
        patentId: 1,
        startDate: currentTime,
        duration: 15768000, // 6 months
        territory: 'US'
      }, accounts.wallet_1);

      expect(result.success).toBe(true);
      expect(result.value).toBe(1);

      const license = contract.getLicense(1);
      expect(license.licensee).toBe(accounts.wallet_1);
      expect(license.patentId).toBe(1);
      expect(license.territory).toBe('US');
      expect(license.active).toBe(true);
    });

    it('should fail to purchase license for inactive patent', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      contract.registerPatent({
        name: 'Inactive Patent',
        description: 'This will be inactive',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 30000,
        royaltyRate: 300,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      // Deactivate patent
      const patent = contract.getPatent(1);
      patent.active = false;
      contract.state.patents.set(1, patent);

      const result = contract.purchaseLicense({
        patentId: 1,
        startDate: currentTime,
        duration: 15768000,
        territory: 'EU'
      }, accounts.wallet_1);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Patent inactive');
    });
  });

  describe('Royalty Payments', () => {
    it('should calculate and pay royalties correctly', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      // Setup: Register patent and purchase license
      contract.registerPatent({
        name: 'Smart Irrigation System',
        description: 'AI-powered irrigation technology',
        category: 3,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 100000,
        royaltyRate: 500, // 5%
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      contract.purchaseLicense({
        patentId: 1,
        startDate: currentTime,
        duration: 31536000,
        territory: 'Global'
      }, accounts.wallet_1);

      // Pay royalty
      const revenueReported = 1000000; // $1M in revenue
      const result = contract.payRoyalty({
        licenseId: 1,
        revenueReported: revenueReported,
        paymentTimestamp: currentTime + 100000
      }, accounts.wallet_1);

      expect(result.success).toBe(true);
      expect(result.value).toBe(50000); // 5% of 1M
      expect(contract.state.royaltyPool).toBe(50000);
    });

    it('should fail royalty payment from non-licensee', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      contract.registerPatent({
        name: 'Test Patent',
        description: 'Test',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 50000,
        royaltyRate: 300,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      contract.purchaseLicense({
        patentId: 1,
        startDate: currentTime,
        duration: 31536000,
        territory: 'US'
      }, accounts.wallet_1);

      // Attempt payment from wrong account
      const result = contract.payRoyalty({
        licenseId: 1,
        revenueReported: 100000,
        paymentTimestamp: currentTime
      }, accounts.wallet_2);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unauthorized');
    });
  });

  describe('Patent Transfer', () => {
    it('should transfer patent ownership successfully', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      contract.registerPatent({
        name: 'Transferable Patent',
        description: 'This will be transferred',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 75000,
        royaltyRate: 400,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      const result = contract.transferPatent({
        patentId: 1,
        newOwner: accounts.wallet_1,
        salePrice: 500000,
        transferTimestamp: currentTime
      }, accounts.deployer);

      expect(result.success).toBe(true);
      
      const patent = contract.getPatent(1);
      expect(patent.owner).toBe(accounts.wallet_1);
    });

    it('should fail transfer from non-owner', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      contract.registerPatent({
        name: 'Protected Patent',
        description: 'Cannot transfer',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 50000,
        royaltyRate: 300,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      const result = contract.transferPatent({
        patentId: 1,
        newOwner: accounts.wallet_2,
        salePrice: 100000,
        transferTimestamp: currentTime
      }, accounts.wallet_1); // Wrong sender

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unauthorized');
    });
  });

  describe('License Revocation', () => {
    it('should allow licensor to revoke license', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      contract.registerPatent({
        name: 'Revocable Patent',
        description: 'License can be revoked',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 50000,
        royaltyRate: 500,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      contract.purchaseLicense({
        patentId: 1,
        startDate: currentTime,
        duration: 31536000,
        territory: 'US'
      }, accounts.wallet_1);

      const result = contract.revokeLicense(1, accounts.deployer);

      expect(result.success).toBe(true);
      
      const license = contract.getLicense(1);
      expect(license.active).toBe(false);
    });

    it('should fail revocation from non-licensor', () => {
      const currentTime = Math.floor(Date.now() / 1000);
      
      contract.registerPatent({
        name: 'Protected License',
        description: 'Cannot revoke',
        category: 1,
        filingDate: currentTime,
        duration: 31536000,
        licenseFee: 50000,
        royaltyRate: 300,
        exclusive: false,
        metadataUri: 'ipfs://QmTest'
      }, accounts.deployer);

      contract.purchaseLicense({
        patentId: 1,
        startDate: currentTime,
        duration: 31536000,
        territory: 'EU'
      }, accounts.wallet_1);

      const result = contract.revokeLicense(1, accounts.wallet_2);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Unauthorized');
    });
  });
});