import { Router } from "express";

import { asyncHandler } from "../middleware/async-handler";
import { getLatestAmfiNavs } from "../services/amfi-nav";

export const navRouter = Router();

/**
 * GET /api/nav/latest?codes=12345,67890
 * Public official AMFI daily NAV snapshot. No API key or CAMS sync required.
 */
navRouter.get(
  "/nav/latest",
  asyncHandler(async (req, res) => {
    const raw = String(req.query.codes ?? "");
    const codes = [...new Set(raw.split(",")
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isSafeInteger(value) && value > 0))];
    if (codes.length === 0 || codes.length > 100) {
      res.status(400).json({
        error: "invalid-scheme-codes",
        message: "Provide between 1 and 100 comma-separated AMFI scheme codes.",
      });
      return;
    }

    const quotes = await getLatestAmfiNavs(codes);
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=900");
    res.status(200).json({
      source: "AMFI",
      fetchedAt: new Date().toISOString(),
      requested: codes.length,
      matched: quotes.length,
      quotes,
    });
  }),
);
