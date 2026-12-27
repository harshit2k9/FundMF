import { Router } from "express";

import { asyncHandler } from "../middleware/async-handler";
import { loadAmfiCatalogue } from "../services/amfi-catalogue";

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

    const catalogue = await loadAmfiCatalogue();
    const quotes = codes.flatMap((code) => {
      const scheme = catalogue.byCode.get(code);
      if (!scheme || scheme.nav == null || !scheme.date) return [];
      return [{
        schemeCode: scheme.schemeCode,
        schemeName: scheme.schemeName,
        fundHouse: scheme.fundHouse,
        category: scheme.category,
        schemeType: scheme.schemeType,
        plan: scheme.plan,
        option: scheme.option,
        isinGrowth: scheme.isinGrowth,
        isinReinvest: scheme.isinReinvest,
        nav: scheme.nav,
        date: scheme.date,
      }];
    });

    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=900");
    res.status(200).json({
      source: "AMFI",
      fetchedAt: new Date(catalogue.fetchedAt).toISOString(),
      requested: codes.length,
      matched: quotes.length,
      quotes,
    });
  }),
);
