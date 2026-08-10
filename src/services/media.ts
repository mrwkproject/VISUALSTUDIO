import type { MediaAsset } from '../types/project';

export interface AssetIdentityResult {
  assets: MediaAsset[];
  effectiveAssetId: string;
  added: boolean;
}

export function resolveAssetIdentity(
  assets: MediaAsset[],
  candidate: MediaAsset,
): AssetIdentityResult {
  const existing = assets.find(
    ({ originalPath }) => originalPath === candidate.originalPath,
  );
  if (existing) {
    return { assets, effectiveAssetId: existing.id, added: false };
  }
  return {
    assets: [...assets, candidate],
    effectiveAssetId: candidate.id,
    added: true,
  };
}
