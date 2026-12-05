// Fixed, fictional store states for the E2E tests.

import type { StoreFile } from "../../src/core/types";

// Article numbers and URLs are made up.

const createdAt = "2026-01-05T08:00:00.000Z";

export const FAVORITES: StoreFile["favorites"] = [
  {
    id: "0b1f6a52-3c4d-4e8f-9a01-111111111111",
    name: "Feuchttücher sensitiv",
    category: "Feuchttücher",
    aliases: ["die üblichen Feuchttücher"],
    dmArticleNumber: "800001",
    dmUrl: "https://www.dm.de/beispiel-feuchttuecher-sensitiv-p800001.html",
    createdAt,
  },
  {
    id: "0b1f6a52-3c4d-4e8f-9a01-222222222222",
    name: "Spülmittel Zitrone",
    category: "Haushalt",
    aliases: [],
    dmArticleNumber: "800002",
    createdAt,
  },
];

export const WIPES_ENTRY = "e0000000-0000-4000-8000-000000000001";
export const SOAP_ENTRY = "e0000000-0000-4000-8000-000000000002";
export const BOUGHT_ENTRY = "e0000000-0000-4000-8000-000000000003";

export function baseStore(): StoreFile {
  return {
    version: 1,
    favorites: structuredClone(FAVORITES),
    list: [
      {
        id: WIPES_ENTRY,
        product: {
          name: "Feuchttücher sensitiv",
          category: "Feuchttücher",
          dmArticleNumber: "800001",
          dmUrl:
            "https://www.dm.de/beispiel-feuchttuecher-sensitiv-p800001.html",
        },
        favoriteId: FAVORITES[0]!.id,
        quantity: 2,
        status: "open",
        addedAt: "2026-02-01T10:00:00.000Z",
      },
      {
        id: SOAP_ENTRY,
        product: {
          name: "Spülmittel Zitrone",
          category: "Haushalt",
          dmArticleNumber: "800002",
        },
        favoriteId: FAVORITES[1]!.id,
        quantity: 1,
        status: "open",
        addedAt: "2026-02-01T10:05:00.000Z",
      },
      {
        id: BOUGHT_ENTRY,
        product: { name: "Zahnseide mint", dmArticleNumber: "800007" },
        quantity: 1,
        status: "bought",
        addedAt: "2026-01-20T10:00:00.000Z",
        boughtAt: "2026-01-22T17:45:00.000Z",
      },
    ],
    processedRequests: [
      {
        requestId: "req-e2e-1",
        payloadHash: "a".repeat(64),
        result: {
          requestId: "req-e2e-1",
          replayed: false,
          entries: [
            {
              entryId: WIPES_ENTRY,
              name: "Feuchttücher sensitiv",
              quantity: 2,
              action: "created",
            },
          ],
        },
        processedAt: "2026-02-01T10:00:00.000Z",
      },
    ],
  };
}
