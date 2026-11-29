// ---------------------------------------------------------------------------
// Document anchor provider abstraction (Step 13.3A).
//
// A "provider" records a document's payload hash into some registry and
// reports back a transaction reference + timestamp. The ONLY implemented
// provider is OFFCHAIN_REGISTRY: it records the hash inside NIAGARA's own
// PostgreSQL database. It is explicitly NOT a blockchain — no wallet, no
// network, no third-party timestamp.
//
// A future public-chain provider would implement the same interface, add its
// own AnchorProvider enum value via migration, populate anchorTxHash, and
// set chainId to the real network identifier. Nothing in this file or in
// anchors.ts assumes a network exists or is free.
// ---------------------------------------------------------------------------

export const OFFCHAIN_REGISTRY_PROVIDER = "OFFCHAIN_REGISTRY" as const;
export const OFFCHAIN_REGISTRY_CHAIN_ID = "OFFCHAIN_REGISTRY" as const;

export interface AnchorRegistration {
  /** Registry status after this call. */
  status: "CONFIRMED";
  /** Public-chain transaction hash — always null for OFFCHAIN_REGISTRY. */
  anchorTxHash: string | null;
  /** Chain/registry identifier (OFFCHAIN_REGISTRY for the local provider). */
  chainId: string;
  /** Registration timestamp. */
  anchoredAt: Date;
}

export interface DocumentAnchorProvider {
  readonly provider: typeof OFFCHAIN_REGISTRY_PROVIDER;
  readonly chainId: string;
  /**
   * Registers `payloadHash` (the document's verified pdfSha256) and returns
   * the registry outcome. Implementations must be idempotent: registering
   * the same hash twice yields the same logical record.
   */
  register(payloadHash: string): Promise<AnchorRegistration>;
}

/**
 * NIAGARA off-chain registry: the "registration" is the DocumentAnchor row
 * itself, written transactionally by the caller. This provider therefore
 * performs no I/O — it only stamps the confirmed outcome.
 */
export function getOffchainRegistryProvider(
  now: () => Date = () => new Date(),
): DocumentAnchorProvider {
  return {
    provider: OFFCHAIN_REGISTRY_PROVIDER,
    chainId: OFFCHAIN_REGISTRY_CHAIN_ID,
    async register() {
      return {
        status: "CONFIRMED",
        anchorTxHash: null,
        chainId: OFFCHAIN_REGISTRY_CHAIN_ID,
        anchoredAt: now(),
      };
    },
  };
}
