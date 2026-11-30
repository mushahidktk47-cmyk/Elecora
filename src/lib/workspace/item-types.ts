/**
 * Item-type vocabularies for the Personal Workspace.
 *
 * Plain module — deliberately NOT in a "use server" file: Next.js
 * requires every value export of a server-action file to be an
 * async function, so const arrays like these break the production
 * build if they live in src/lib/workspace/personal.ts.
 */

export const collectionItemTypes = ["saved_calculation", "verified_block", "lesson", "note"] as const;
export type CollectionItemType = (typeof collectionItemTypes)[number];

export const favoriteItemTypes = [
  "saved_calculation",
  "verified_block",
  "lesson",
  "calculator",
] as const;
export type FavoriteItemType = (typeof favoriteItemTypes)[number];
