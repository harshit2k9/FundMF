import { Router } from "express";

import { asyncHandler } from "../middleware/async-handler";
import { getSchemeDetails, resolveSchemes, type SchemeResolveInput } from "../services/scheme-details";

export const schemeRouter = Router();

const MAX_RESOLVE_ITEMS = 200;

/**
 * POST /api/schemes/resolve
 * Body: { "holdings": [ { "code": 123456, "name": "Scheme name" }, ... ] }
 *
 * Converts CAMS/RTA scheme codes to AMFI codes (by code when it is valid,
 * else by scheme name) and returns the official AMFI NAV, plan, option, fund
 * house, category and ISIN for each holding. Items that cannot be resolved are
 * left out of `resolved`, so callers match on `index`.
 */
schemeRouter.post(
  "/schemes/resolve",
  asyncHandler(async (req, res) => {
    const raw = (req.body ?? {}) as { holdings?: unknown };
    if (!Array.isArray(raw.holdings) || raw.holdings.length === 0 || raw.holdings.length > MAX_RESOLVE_ITEMS) {
      res.status(400).json({
        error: "invalid-holdings",
        message: `Provide holdings as an array of 1 to ${MAX_RESOLVE_ITEMS} { code, name } items.`,
      });
      return;
    }

    const items: SchemeResolveInput[] = raw.holdings.map((item) => {
      if (!item || typeof item !== "object") return {};
      const value = item as { code?: unknown; name?: unknown };
      const code = Number(value.code);
      return {
        code: Number.isFinite(code) ? code : 0,
        name: typeof value.name === "string" ? value.name : "",
      };
    });

    try {
      const result = await resolveSchemes(items);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({
        source: result.source,
        fetchedAt: result.fetchedAt,
        requested: items.length,
        matched: result.resolved.length,
        resolved: result.resolved,
      });
    } catch (error) {
      res.status(503).json({
        error: "nav-source-unavailable",
        message: "The official AMFI NAV file is not reachable right now. Try again shortly.",
        detail: error instanceof Error ? error.message : undefined,
      });
    }
  }),
);

/**
 * GET /api/schemes/:code
 * Scheme details, latest NAV, NAV history (about 5 years, from api.mfapi.in)
 * and trailing returns for one AMFI scheme code.
 */
schemeRouter.get(
  "/schemes/:code",
  asyncHandler(async (req, res) => {
    const code = Number(req.params.code);
    if (!Number.isSafeInteger(code) || code <= 0) {
      res.status(400).json({
        error: "invalid-scheme-code",
        message: "Scheme code must be a positive integer.",
      });
      return;
    }

    try {
      const details = await getSchemeDetails(code);
      if (!details) {
        res.status(404).json({
          error: "scheme-not-found",
          message: `No AMFI scheme with code ${code}.`,
        });
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=1800");
      res.status(200).json({ source: details.source, scheme: details });
    } catch (error) {
      res.status(503).json({
        error: "nav-source-unavailable",
        message: "The official AMFI NAV file is not reachable right now. Try again shortly.",
        detail: error instanceof Error ? error.message : undefined,
      });
    }
  }),
);
