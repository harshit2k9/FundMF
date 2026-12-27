import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/info_row.dart';
import '../../../../core/widgets/status_badge.dart';
import '../../domain/scheme_details.dart';
import '../../domain/scheme_holding.dart';
import '../portfolio_providers.dart';

/// Full position dossier for one scheme, opened from the holdings list.
///
/// The position figures come from the transaction ledger. Scheme details (fund
/// house, category, plan, option, ISIN), NAV history and returns are loaded
/// from the Fundmf backend for the resolved AMFI scheme code.
class SchemeDetailSheet extends ConsumerStatefulWidget {
  const SchemeDetailSheet({super.key, required this.holding});

  final SchemeHolding holding;

  static Future<void> show(BuildContext context, SchemeHolding holding) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => SchemeDetailSheet(holding: holding),
    );
  }

  @override
  ConsumerState<SchemeDetailSheet> createState() => _SchemeDetailSheetState();
}

class _SchemeDetailSheetState extends ConsumerState<SchemeDetailSheet> {
  SchemeDetails? _details;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    if (widget.holding.amfiCode > 0) {
      _loading = true;
      _fetchDetails();
    }
  }

  Future<void> _fetchDetails() async {
    final amfiCode = widget.holding.amfiCode;
    final details = await ref.read(navRepositoryProvider).schemeDetails(amfiCode);
    if (!mounted) return;
    setState(() {
      _details = details;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final holding = widget.holding;
    final details = _details;
    final color = AppColors.forChange(holding.pnl);

    final fundHouse = holding.fundHouse.isNotEmpty
        ? holding.fundHouse
        : (details?.fundHouse ?? '');
    final category = holding.category.isNotEmpty
        ? holding.category
        : (details?.category ?? '');

    return DraggableScrollableSheet(
      initialChildSize: 0.82,
      minChildSize: 0.45,
      maxChildSize: 0.96,
      expand: false,
      builder: (context, controller) {
        return Container(
          decoration: const BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
          ),
          child: ListView(
            controller: controller,
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 32),
            children: <Widget>[
              Center(
                child: Container(
                  width: 38,
                  height: 3,
                  decoration: BoxDecoration(
                    color: AppColors.borderStrong,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Row(
                children: <Widget>[
                  StatusBadge(
                    label: holding.navAvailable ? 'LIVE NAV' : 'AVG. COST',
                    color: holding.navAvailable
                        ? AppColors.emeraldDeep
                        : AppColors.slate,
                    wash: holding.navAvailable
                        ? AppColors.emeraldWash
                        : AppColors.surfaceMuted,
                  ),
                  const Spacer(),
                  Text(
                    holding.amfiCode > 0 ? 'AMFI ${holding.amfiCode}' : '',
                    style: const TextStyle(
                      fontSize: 10.5,
                      color: AppColors.slate,
                      letterSpacing: 0.4,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                holding.schemeName,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  height: 1.4,
                  letterSpacing: -0.2,
                ),
              ),
              if (fundHouse.isNotEmpty || category.isNotEmpty) ...<Widget>[
                const SizedBox(height: 4),
                Text(
                  <String>[fundHouse, category]
                      .where((part) => part.isNotEmpty)
                      .join('  ·  '),
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.slate,
                    height: 1.4,
                  ),
                ),
              ],
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.ink,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      'CURRENT VALUE',
                      style: TextStyle(
                        fontSize: 8.5,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.2,
                        color: AppColors.goldSoft.withValues(alpha: 0.9),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      Formatters.currency(holding.currentValue),
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 26,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -1,
                        fontFeatures: <FontFeature>[
                          FontFeature.tabularFigures(),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      '${Formatters.signedCurrency(holding.pnl)}  ·  '
                      '${Formatters.signedPercent(holding.pnlPercent)}  ·  '
                      'CAGR ${Formatters.signedPercent(holding.cagrPercent)}',
                      style: TextStyle(
                        color: holding.pnl >= 0
                            ? AppColors.emeraldSoft
                            : AppColors.coralSoft,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                decoration: BoxDecoration(
                  color: AppColors.surfaceMuted,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  children: <Widget>[
                    InfoRow(
                      label: 'Units held',
                      value: Formatters.units(holding.units),
                      monospace: true,
                    ),
                    const Divider(height: 1),
                    InfoRow(
                      label: 'Invested',
                      value: Formatters.currency(holding.investedAmount),
                      monospace: true,
                    ),
                    const Divider(height: 1),
                    InfoRow(
                      label: 'Average NAV',
                      value: Formatters.nav(holding.averageNav),
                      monospace: true,
                    ),
                    const Divider(height: 1),
                    InfoRow(
                      label: holding.navAvailable ? 'Latest NAV' : 'NAV (cost)',
                      value: Formatters.nav(holding.currentNav),
                      monospace: true,
                    ),
                    const Divider(height: 1),
                    InfoRow(
                      label: 'NAV date',
                      value: Formatters.date(holding.navDate),
                    ),
                    const Divider(height: 1),
                    InfoRow(
                      label: 'Portfolio share',
                      value: Formatters.percent(holding.allocationPercent),
                      valueColor: AppColors.goldDeep,
                    ),
                    const Divider(height: 1),
                    InfoRow(label: 'Folios', value: holding.folioLabel),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'SCHEME DETAILS',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.1,
                  color: AppColors.slate,
                ),
              ),
              const SizedBox(height: 8),
              if (holding.amfiCode <= 0)
                const Text(
                  'No AMFI scheme code could be resolved for this holding yet.',
                  style: TextStyle(
                    fontSize: 11.5,
                    color: AppColors.slateLight,
                    height: 1.5,
                  ),
                )
              else if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 14),
                  child: Row(
                    children: <Widget>[
                      SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                      SizedBox(width: 10),
                      Text(
                        'Loading scheme details…',
                        style: TextStyle(fontSize: 11.5, color: AppColors.slate),
                      ),
                    ],
                  ),
                )
              else if (details == null)
                const Text(
                  'Scheme details are unavailable right now. Check your connection and try again.',
                  style: TextStyle(
                    fontSize: 11.5,
                    color: AppColors.slateLight,
                    height: 1.5,
                  ),
                )
              else ...<Widget>[
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceMuted,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    children: <Widget>[
                      InfoRow(
                        label: 'AMFI code',
                        value: '${details.schemeCode}',
                        monospace: true,
                      ),
                      const Divider(height: 1),
                      InfoRow(label: 'Fund house', value: details.fundHouse),
                      const Divider(height: 1),
                      InfoRow(label: 'Category', value: details.category),
                      const Divider(height: 1),
                      InfoRow(
                        label: 'Type',
                        value: details.schemeType,
                      ),
                      const Divider(height: 1),
                      InfoRow(label: 'Plan', value: details.plan),
                      const Divider(height: 1),
                      InfoRow(label: 'Option', value: details.option),
                      const Divider(height: 1),
                      InfoRow(
                        label: 'ISIN (Growth)',
                        value: details.isinGrowth,
                        monospace: true,
                      ),
                      const Divider(height: 1),
                      InfoRow(
                        label: 'ISIN (Reinvest)',
                        value: details.isinReinvest,
                        monospace: true,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Expanded(
                      child: _ReturnStat(
                        label: '1Y',
                        value: details.returns.oneYear,
                      ),
                    ),
                    Expanded(
                      child: _ReturnStat(
                        label: '3Y',
                        value: details.returns.threeYear,
                      ),
                    ),
                    Expanded(
                      child: _ReturnStat(
                        label: '5Y',
                        value: details.returns.fiveYear,
                      ),
                    ),
                    Expanded(
                      child: _ReturnStat(
                        label: 'Inception',
                        value: details.returns.sinceInception,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
                  decoration: BoxDecoration(
                    color: AppColors.surfaceMuted,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      const Text(
                        'NAV HISTORY (5Y)',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 1.1,
                          color: AppColors.slate,
                        ),
                      ),
                      const SizedBox(height: 10),
                      _NavHistoryChart(
                        points: details.history,
                        lineColor: details.history.length >= 2 &&
                                details.history.last.nav >= details.history.first.nav
                            ? AppColors.emerald
                            : AppColors.coral,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Source: ${details.source}. End-of-day AMFI NAVs. '
                        '1Y, 3Y and 5Y returns are annualised (CAGR).',
                        style: const TextStyle(
                          fontSize: 10,
                          color: AppColors.slateLight,
                          height: 1.5,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 14),
              Text(
                'Returns use the average-cost method: redemptions reduce the '
                'cost basis at the running average NAV. ${color == AppColors.slate ? '' : 'Valuation follows the latest AMFI NAV published for this scheme.'}',
                style: const TextStyle(
                  fontSize: 10.5,
                  color: AppColors.slateLight,
                  height: 1.5,
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _ReturnStat extends StatelessWidget {
  const _ReturnStat({required this.label, required this.value});

  final String label;
  final double? value;

  @override
  Widget build(BuildContext context) {
    final color = value == null
        ? AppColors.slate
        : (value! >= 0 ? AppColors.emeraldDeep : AppColors.coralDeep);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          label.toUpperCase(),
          style: const TextStyle(
            fontSize: 8.5,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: AppColors.slateLight,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          value == null ? '—' : Formatters.signedPercent(value),
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
            color: color,
            fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
          ),
        ),
      ],
    );
  }
}

class _NavHistoryChart extends StatelessWidget {
  const _NavHistoryChart({required this.points, required this.lineColor});

  final List<NavPoint> points;
  final Color lineColor;

  @override
  Widget build(BuildContext context) {
    if (points.length < 2) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 18),
        child: Text(
          'Not enough NAV history to draw a chart yet.',
          style: TextStyle(fontSize: 11.5, color: AppColors.slate),
        ),
      );
    }
    return SizedBox(
      height: 130,
      width: double.infinity,
      child: CustomPaint(
        painter: _NavChartPainter(points: points, lineColor: lineColor),
      ),
    );
  }
}

class _NavChartPainter extends CustomPainter {
  _NavChartPainter({required this.points, required this.lineColor});

  final List<NavPoint> points;
  final Color lineColor;

  @override
  void paint(Canvas canvas, Size size) {
    if (points.length < 2 || size.width <= 0 || size.height <= 0) return;

    var min = points.first.nav;
    var max = points.first.nav;
    for (final point in points) {
      min = math.min(min, point.nav);
      max = math.max(max, point.nav);
    }
    if (min == max) {
      min -= 1;
      max += 1;
    }
    final span = max - min;

    final offsets = <Offset>[];
    for (var i = 0; i < points.length; i++) {
      final x = size.width * i / (points.length - 1);
      final y = size.height - ((points[i].nav - min) / span) * size.height;
      offsets.add(Offset(x, y));
    }

    final line = Path()..moveTo(offsets.first.dx, offsets.first.dy);
    for (var i = 1; i < offsets.length; i++) {
      line.lineTo(offsets[i].dx, offsets[i].dy);
    }

    final fill = Path()
      ..moveTo(offsets.first.dx, size.height)
      ..lineTo(offsets.first.dx, offsets.first.dy);
    for (var i = 1; i < offsets.length; i++) {
      fill.lineTo(offsets[i].dx, offsets[i].dy);
    }
    fill
      ..lineTo(offsets.last.dx, size.height)
      ..close();

    final bounds = Rect.fromLTWH(0, 0, size.width, size.height);
    canvas.drawPath(
      fill,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: <Color>[
            lineColor.withValues(alpha: 0.22),
            lineColor.withValues(alpha: 0.02),
          ],
        ).createShader(bounds),
    );
    canvas.drawPath(
      line,
      Paint()
        ..color = lineColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.2
        ..strokeJoin = StrokeJoin.round
        ..strokeCap = StrokeCap.round,
    );
    canvas.drawCircle(offsets.last, 3.5, Paint()..color = lineColor);
  }

  @override
  bool shouldRepaint(covariant _NavChartPainter oldDelegate) =>
      oldDelegate.points != points || oldDelegate.lineColor != lineColor;
}
