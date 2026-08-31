/* ==========================================================================
 * Nxtcell MES — views/terminal.js
 * Shop-floor station terminal: the screen an operator actually works on.
 * Scan a unit, follow the work instruction, capture the measurement, pass or
 * fail, and the confirmation, genealogy and audit entries write themselves.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, App = MES.app, RBAC = MES.rbac, E = MES.engine, C = MES.charts;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  const T = {
    stationId: null,
    unitId: null,
    log: [],
    counters: { pass: 0, fail: 0 },
    lastCycle: null,
    startedAt: null
  };

  function defaultStation() {
    const mine = DB.all('lines').filter((l) => l.plantId === RBAC.plantId());
    const running = mine.filter((l) => l.currentWoId);
    const line = running.find((l) => l.id.indexOf('ASSY') >= 0) || running[0]
      || mine.find((l) => l.id.indexOf('ASSY') >= 0) || mine[0];
    const sts = U.sortBy(DB.by('stations', 'lineId', line.id), 'seq');
    const pref = sts.find((s) => s.opCode === 'IMEI') || sts.find((s) => s.opCode === 'FQC') || sts.find((s) => s.serialCapture) || sts[0];
    return pref ? pref.id : null;
  }

  function measurementFor(station) {
    if (!station.spcChar) return null;
    const ch = DB.get('inspectionChars', 'IC-' + station.spcChar);
    if (!ch || ch.target == null) return null;
    const sd = (ch.usl - ch.lsl) / 10;
    const seed = U.rng(U.hashStr(String(T.unitId) + ch.code));
    return { ch, value: U.round(seed.norm(ch.target, sd), 3) };
  }

  App.register('/terminal', {
    title: 'Station terminal',
    perm: 'exec.terminal.use',
    render() {
      if (!T.stationId || !DB.get('stations', T.stationId)) { T.stationId = defaultStation(); T.log = []; T.counters = { pass: 0, fail: 0 }; }
      const station = DB.get('stations', T.stationId);
      const line = DB.get('lines', station.lineId);
      const wo = line.currentWoId ? DB.get('workOrders', line.currentWoId)
        : MES.execution.dispatchList(line.id)[0];
      const woOp = wo ? MES.execution.opsFor(wo.id).find((o) => o.seq === station.seq) : null;
      const unit = T.unitId ? DB.get('units', T.unitId) : null;
      const meas = unit ? measurementFor(station) : null;
      const defects = DB.all('defectCodes').filter((d) => d.opCode === station.opCode);
      const sop = DB.all('sops').find((s) => s.area === (station.workCenterId === 'WC-SMT' ? 'SMT' : station.workCenterId === 'WC-TEST' ? 'TEST' : station.workCenterId === 'WC-PACK' ? 'PACKING' : 'ASSEMBLY'));
      const total = T.counters.pass + T.counters.fail;
      const fpy = total ? (T.counters.pass / total) * 100 : 100;
      const shiftUnits = DB.by('unitEvents', 'stationId', station.id).filter((e) => e.at >= MES.execution.shiftStart(Date.now()));

      const lines = DB.all('lines').filter((l) => l.plantId === RBAC.plantId());

      return H.page({
        title: 'Station terminal',
        subtitle: 'The operator view — every action posts a confirmation, a unit event and an audit record',
        actions: `<select class="input sm" style="width:auto" data-action="term-line">
            ${lines.map((l) => `<option value="${l.id}"${l.id === station.lineId ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}
          </select>
          <select class="input sm" style="width:auto" data-action="term-station">
            ${U.sortBy(DB.by('stations', 'lineId', station.lineId), 'seq').map((s) => `<option value="${s.id}"${s.id === station.id ? ' selected' : ''}>${s.seq} · ${esc(s.opCode)} — ${esc(s.name.split('·').pop().trim())}</option>`).join('')}
          </select>`,
        body: `
        <div class="grid g-2-1">
          <div class="terminal">
            <div class="t-head">
              <div class="brand-mark" style="width:30px;height:30px">NX</div>
              <div>
                <div style="font-weight:600">${esc(station.name)}</div>
                <div style="font-size:11.5px;color:#93a3b8">${esc(station.id)} · ${esc(station.terminalIp)} · ${esc(station.type)}${station.serialCapture ? ' · serial capture' : ''}</div>
              </div>
              <div class="spacer"></div>
              <div style="text-align:right">
                <div style="font-size:11.5px;color:#93a3b8">Operator</div>
                <div style="font-weight:600">${esc(RBAC.user().name)}</div>
              </div>
            </div>
            <div class="t-body">
              ${wo ? `<div class="row" style="gap:14px;margin-bottom:14px">
                <div class="t-metric" style="flex:1"><div class="l">Work order</div><div class="v" style="font-size:17px">${esc(wo.number)}</div>
                  <div style="font-size:11.5px;color:#93a3b8">${esc(wo.itemCode)}${wo.colorVariant ? ' · ' + esc(wo.colorVariant) : ''}</div></div>
                <div class="t-metric"><div class="l">Target</div><div class="v">${U.fmtInt(wo.qty)}</div></div>
                <div class="t-metric"><div class="l">Done</div><div class="v">${U.fmtInt(woOp ? woOp.goodQty : wo.goodQty)}</div></div>
                <div class="t-metric"><div class="l">Takt</div><div class="v">${U.fmtNum(3600 / wo.cph, 1)}<span style="font-size:12px">s</span></div></div>
              </div>` : `<div class="t-metric" style="margin-bottom:14px">No work order loaded on ${esc(line.name)}</div>`}

              <div class="scan-box">
                ${H.icon('scan', 22)}
                <input class="scan" id="scan-input" placeholder="Scan serial or IMEI…" value="${unit ? esc(unit.serialNo) : ''}" autocomplete="off" data-action="term-scan">
                <button class="btn primary" data-action="term-next" ${wo ? '' : 'disabled'}>Next unit</button>
              </div>

              ${unit ? `
                <div class="grid g2 mt16" style="gap:14px">
                  <div>
                    ${H.kv([
                      ['Serial', `<span class="mono" style="color:#fff">${esc(unit.serialNo)}</span>`],
                      ['IMEI 1', unit.imei ? `<span class="mono" style="color:#fff">${esc(unit.imei)}</span>` : '—'],
                      ['IMEI 2', unit.imei2 ? `<span class="mono" style="color:#fff">${esc(unit.imei2)}</span>` : '—'],
                      ['Model', `<span style="color:#fff">${esc(unit.model)} ${esc(unit.color || '')}</span>`],
                      ['Firmware', unit.firmware ? `<span class="mono" style="color:#fff">${esc(unit.firmware)}</span>` : '—'],
                      ['Last operation', `<span style="color:#fff">${unit.currentOpSeq ? esc(String(unit.currentOpSeq)) : 'none'}</span>`],
                      ['Status', H.status(unit.status)]
                    ])}
                  </div>
                  <div>
                    ${meas ? `<div class="field"><label style="color:#93a3b8">${esc(meas.ch.name)} (${esc(meas.ch.uom)})</label>
                      <input class="input" id="meas-input" value="${meas.value}" style="background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.16);color:#fff;font-family:var(--font-mono);font-size:17px;height:40px">
                      <div class="hint" style="color:#93a3b8">Spec ${esc(String(meas.ch.lsl))} – ${esc(String(meas.ch.usl))} ${esc(meas.ch.uom)} · target ${esc(String(meas.ch.target))}</div></div>` : ''}
                    <div class="row mt16" style="gap:10px">
                      <button class="btn lg block" style="background:#0e8a4f;border-color:#0e8a4f;color:#fff;flex:1" data-action="term-pass">${H.icon('check', 17)} PASS</button>
                      <button class="btn lg block" style="background:#c02626;border-color:#c02626;color:#fff;flex:1" data-action="term-fail">${H.icon('x', 17)} FAIL</button>
                    </div>
                  </div>
                </div>` : `<div class="mt16" style="text-align:center;color:#93a3b8;padding:26px">
                  Scan a unit or press <b style="color:#fff">Next unit</b> to pull the next item from the line buffer.</div>`}

              <div class="row mt16" style="gap:14px">
                <div class="t-metric" style="flex:1"><div class="l">Session pass</div><div class="v" style="color:#34d399">${T.counters.pass}</div></div>
                <div class="t-metric" style="flex:1"><div class="l">Session fail</div><div class="v" style="color:#f87171">${T.counters.fail}</div></div>
                <div class="t-metric" style="flex:1"><div class="l">Session FPY</div><div class="v">${U.fmtNum(fpy, 1)}<span style="font-size:12px">%</span></div></div>
                <div class="t-metric" style="flex:1"><div class="l">Station · shift</div><div class="v">${U.fmtInt(shiftUnits.length)}</div></div>
              </div>

              <div class="row mt16" style="gap:10px;flex-wrap:wrap">
                <button class="btn" style="background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.14);color:#fff" data-action="andon-new" data-line="${station.lineId}">${H.icon('bell', 14)} Call for help</button>
                <button class="btn" style="background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.14);color:#fff" data-action="dt-new" data-line="${station.lineId}">${H.icon('pause', 14)} Report stoppage</button>
                <button class="btn" style="background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.14);color:#fff" data-nav="#/shopfloor?line=${station.lineId}">${H.icon('factory', 14)} Line board</button>
                <div class="spacer"></div>
                <span style="font-size:11.5px;color:#93a3b8">Terminal ${esc(station.terminalIp)} · heartbeat ${esc(U.fmtAgo(Date.now() - (U.hashStr(station.id) % 42) * 1000))}</span>
              </div>

              <div class="mt16">
                <div style="font-size:10.5px;color:#93a3b8;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Last units through this station</div>
                ${(function () {
                  const evs = U.sortBy(DB.by('unitEvents', 'stationId', station.id), 'at', 'desc').slice(0, 8);
                  if (!evs.length) return '<div style="color:#93a3b8;font-size:12px">Nothing recorded yet on this shift.</div>';
                  return `<table class="tbl dense" style="color:#cbd5e1">
                    <thead><tr style="background:transparent"><th style="background:transparent;border-color:rgba(255,255,255,.09)">Time</th>
                      <th style="background:transparent;border-color:rgba(255,255,255,.09)">Serial</th>
                      <th style="background:transparent;border-color:rgba(255,255,255,.09)">IMEI</th>
                      <th style="background:transparent;border-color:rgba(255,255,255,.09)">Operator</th>
                      <th style="background:transparent;border-color:rgba(255,255,255,.09)" class="num">Cycle</th>
                      <th style="background:transparent;border-color:rgba(255,255,255,.09)">Result</th></tr></thead><tbody>
                    ${evs.map((e) => `<tr><td style="border-color:rgba(255,255,255,.06)" class="small">${esc(U.fmtTime(e.at))}</td>
                      <td style="border-color:rgba(255,255,255,.06)" class="mono xs">${esc(e.serialNo)}</td>
                      <td style="border-color:rgba(255,255,255,.06)" class="mono xs">${esc(e.imei || '—')}</td>
                      <td style="border-color:rgba(255,255,255,.06)" class="small">${e.operatorId ? esc(U.truncate(DB.label('users', e.operatorId), 16)) : 'automatic'}</td>
                      <td style="border-color:rgba(255,255,255,.06)" class="num">${e.cycleSec ? U.fmtNum(e.cycleSec, 1) + ' s' : '—'}</td>
                      <td style="border-color:rgba(255,255,255,.06)">${e.result === 'PASS' ? H.badge('Pass', 'ok') : H.badge('Fail', 'danger')}</td></tr>`).join('')}
                  </tbody></table>`;
                })()}
              </div>
            </div>
          </div>

          <div>
            ${H.card({
              title: 'Work instruction',
              subtitle: sop ? sop.code + ' rev ' + sop.rev : 'Standard work',
              body: `<div class="small">
                <div class="b mb8">${esc(woOp ? woOp.name : station.opCode)}</div>
                <ol style="margin:0;padding-left:18px;line-height:1.75">
                  ${instructionsFor(station).map((s) => `<li>${esc(s)}</li>`).join('')}
                </ol>
                ${station.spcChar ? `<div class="mt12 small muted">Measurement <b>${esc(DB.get('inspectionChars', 'IC-' + station.spcChar).name)}</b> is captured on every unit and streams to the SPC chart.</div>` : ''}
                ${sop ? `<div class="mt12 xs subtle">${esc(sop.title)} · effective ${esc(U.fmtDate(sop.effectiveFrom))} · next review ${esc(U.fmtDate(sop.nextReviewAt))}</div>` : ''}
              </div>`
            })}
            ${H.card({
              title: 'Session log', tight: true, cls: 'mt12',
              body: T.log.length ? `<table class="tbl dense"><thead><tr><th>Time</th><th>Serial</th><th>Result</th><th>Note</th></tr></thead><tbody>
                ${T.log.slice(0, 12).map((l) => `<tr><td class="small">${esc(U.fmtTime(l.at))}</td>
                  <td class="mono xs">${esc(l.serial)}</td>
                  <td>${l.result === 'PASS' ? H.badge('Pass', 'ok') : H.badge('Fail', 'danger')}</td>
                  <td class="xs subtle">${esc(l.note || '')}</td></tr>`).join('')}</tbody></table>`
                : H.empty('No units processed in this session yet', 'scan')
            })}
            ${H.card({
              title: 'Station output — last 12 h', tight: false, cls: 'mt12',
              body: (function () {
                const evs = DB.by('unitEvents', 'stationId', station.id).filter((e) => e.at >= Date.now() - 12 * 3600000);
                const buckets = U.range(12).map((i) => {
                  const t0 = Date.now() - (11 - i) * 3600000;
                  const list = evs.filter((e) => e.at >= t0 - 1800000 && e.at < t0 + 1800000);
                  return { label: U.pad(new Date(t0).getHours(), 2), pass: list.filter((e) => e.result === 'PASS').length, fail: list.filter((e) => e.result === 'FAIL').length };
                });
                return `<div class="chart-holder" style="height:130px">${C.bar({
                  series: [{ name: 'Pass', values: buckets.map((b) => b.pass), color: 'var(--chart-1)' },
                    { name: 'Fail', values: buckets.map((b) => b.fail), color: 'var(--chart-5)' }],
                  labels: buckets.map((b) => b.label), stacked: true, height: 130, width: 460, pad: { l: 30, r: 8, t: 8, b: 20 }
                })}</div>
                <div class="row small muted mt8" style="gap:14px">
                  <span>${U.fmtInt(evs.filter((e) => e.result === 'PASS').length)} passed</span>
                  <span>${U.fmtInt(evs.filter((e) => e.result === 'FAIL').length)} failed</span>
                  <span>Mean cycle ${evs.length ? U.fmtNum(U.stats.mean(evs.filter((e) => e.cycleSec).map((e) => e.cycleSec)), 1) : '—'} s</span>
                </div>`;
              })()
            })}
            ${defects.length ? H.card({
              title: 'Defect codes at this station', tight: true, cls: 'mt12',
              body: `<table class="tbl dense"><thead><tr><th>Code</th><th>Description</th><th>Severity</th></tr></thead><tbody>
                ${defects.map((d) => `<tr><td class="mono xs">${esc(d.code)}</td><td class="small">${esc(d.name)}</td><td>${H.status(d.severity)}</td></tr>`).join('')}</tbody></table>`
            }) : ''}
          </div>
        </div>`
      });
    },
    mount(root) {
      const el = root.querySelector('#scan-input');
      if (el) el.focus();
    }
  });

  function instructionsFor(station) {
    const MAP = {
      PASTE: ['Verify paste life and jar temperature on the label.', 'Confirm the correct stencil is loaded and clean.', 'Start the print cycle and check the first article under SPI.', 'Record the deposit height reading.'],
      SPI: ['Confirm the golden board correlation from the shift start.', 'Load the panel and run the inspection.', 'Review any flagged pads before release.'],
      PNP1: ['Verify feeder setup against the loading list.', 'Confirm no missing reels and check splice tape.', 'Start placement and monitor pick error rate.'],
      PNP2: ['Confirm fine-pitch nozzle condition.', 'Verify vision calibration status.', 'Run the panel and watch for skew alarms.'],
      REFLOW: ['Confirm the loaded profile matches the product.', 'Verify the peak temperature reading from the last profile board.', 'Load panels with the correct spacing.'],
      AOI: ['Confirm the correct program is loaded for the model.', 'Inspect the board and confirm or reject each flagged defect.', 'Route rejects to the repair bench with a defect tag.'],
      XRAY: ['Select the BGA sampling program.', 'Inspect voiding and head-in-pillow indications.', 'Record the verdict against the panel serial.'],
      ICT: ['Load the fixture for the model and check probe condition.', 'Run the test and read the verdict.', 'Failing boards go to the repair bench with the failure node printed.'],
      PREP: ['Scan the PCBA serial and verify it matches the work order.', 'Check the kit is complete against the pick list.', 'Confirm ESD wrist strap test is green.'],
      CAM: ['Fit the camera module and verify the connector is fully seated.', 'Torque the bracket to specification.', 'Peel the lens protector only at the final station.'],
      LCD: ['Clean the bonding surface and inspect for particles.', 'Align the display and apply the specified bonding pressure.', 'Check for gaps at all four corners.'],
      BATT: ['Verify the battery lot is within shelf life.', 'Seat the connector and confirm the latch.', 'Never force or deform the cell — reject damaged cells to the MRB bin.'],
      CLOSE: ['Apply the adhesive frame without stretching.', 'Close the housing evenly from the centre outwards.', 'Verify there is no gap above 0.15 mm.'],
      SCREW: ['Confirm the daily torque verification is complete.', 'Follow the tightening sequence shown on the screen.', 'Any cross-thread event is scrapped, not reworked.'],
      IMEI: ['Scan the device serial.', 'The MES allocates the next IMEI from the reserved TAC block.', 'Write the IMEI and firmware, then read back and verify.', 'Confirm the printed label matches the read-back value.'],
      RFCAL: ['Place the device in the shielded fixture and close the lid.', 'Run the calibration for every band in the test program.', 'Confirm Tx power and EVM are inside the limits.'],
      WLAN: ['Run the Wi-Fi, Bluetooth and GNSS verification sequence.', 'Confirm the MAC address is programmed and unique.'],
      FUNC: ['Run the functional suite: touch, sensors, audio, camera, charging.', 'Confirm every subtest reports pass.', 'Log the failing subtest name on any reject.'],
      AGING: ['Load the rack and start the burn-in cycle.', 'Confirm the rack slot against the device serial.'],
      COSM: ['Inspect under 800 lux at 30 cm for 10 seconds per face.', 'Compare against the limit samples on the bench.', 'Grade any finding against the cosmetic standard.'],
      FQC: ['Scan the device and confirm the IMEI read-back matches the label.', 'Verify the accessories and configuration against the order.', 'Approve or reject the unit.'],
      KIT: ['Assemble the in-box kit per the packing list for this SKU.', 'Confirm the charger variant matches the market.'],
      LABEL: ['Confirm the label template and revision.', 'Print, apply and verify the barcode grade is B or better.'],
      BOXP: ['Insert the device and accessories, close and seal the box.', 'Apply the tamper-evident seals.'],
      WEIGH: ['Place the pack on the check-weigher.', 'Any pack outside the weight window is opened and re-checked.'],
      CARTON: ['Scan each retail box into the carton.', 'The carton closes automatically when the pack quantity is reached.'],
      PALLET: ['Scan cartons onto the pallet, wrap and apply the pallet label.'],
      OQA: ['Draw the AQL sample for the lot size shown.', 'Inspect against the outgoing plan and record the verdict.'],
      PAIR: ['Pair the device, verify firmware version and battery reporting.'],
      INCOM: ['Verify the incoming module lot and inspection status before use.'],
      DEPANEL: ['Load the panel, confirm the routing program and depanel.'],
      SHIELD: ['Place the shield can, verify seating and continuity.'],
      REPAIR: ['Diagnose to component level, replace, and re-run the full test flow.']
    };
    return MAP[station.opCode] || ['Follow the standard work posted at the station.', 'Scan the unit, complete the operation, confirm the result.'];
  }

  /* ------------------------------------------------------------ actions -- */
  MES.actions['term-line'] = function (el) {
    const sts = U.sortBy(DB.by('stations', 'lineId', el.value), 'seq');
    T.stationId = sts.length ? sts[0].id : null; T.unitId = null; App.render();
  };
  MES.actions['term-station'] = function (el) { T.stationId = el.value; T.unitId = null; App.render(); };

  MES.actions['term-next'] = function () {
    const station = DB.get('stations', T.stationId);
    const line = DB.get('lines', station.lineId);
    const wo = line.currentWoId ? DB.get('workOrders', line.currentWoId) : MES.execution.dispatchList(line.id)[0];
    if (!wo) return H.err('No work order', 'Load an order on this line first');
    let unit = DB.all('units').find((u) => u.woId === wo.id && u.status === 'WIP' && (u.currentOpSeq || 0) < station.seq);
    if (!unit) {
      const r = E.try('unit.create', { woId: wo.id });
      if (!r.ok) return H.err('Could not start a unit', r.error.message);
      unit = r.result.unit;
    }
    T.unitId = unit.id; T.startedAt = Date.now();
    App.render();
  };

  MES.actions['term-scan:input'] = function () { /* live scan handled on Enter */ };
  MES.actions['term-scan'] = function (el, e) {
    if (e.type !== 'change' && !(e.key === 'Enter')) return;
    const u = MES.serial.unitByAny(el.value);
    if (!u) return H.err('Not found', 'No unit matches ' + el.value);
    T.unitId = u.id; App.render();
  };

  function record(result, defectCode, scrap) {
    const station = DB.get('stations', T.stationId);
    const unit = DB.get('units', T.unitId);
    if (!unit) return;
    const meas = measurementFor(station);
    const input = document.getElementById('meas-input');
    const value = input ? Number(input.value) : (meas ? meas.value : null);
    const measurements = meas ? [{ char: meas.ch.code, value, uom: meas.ch.uom, lsl: meas.ch.lsl, usl: meas.ch.usl }] : [];
    const cycle = T.startedAt ? U.round((Date.now() - T.startedAt) / 1000, 1) : null;

    const r = E.try('unit.record', {
      unitId: unit.id, seq: station.seq, opCode: station.opCode,
      opName: station.name, stationId: station.id, result,
      defectCode, scrap, cycleSec: cycle, measurements
    });
    if (!r.ok) return H.err('Rejected', r.error.message);

    // post the operation confirmation for one unit
    const wo = DB.get('workOrders', unit.woId);
    if (wo && wo.status === 'IN_PROGRESS') {
      const op = MES.execution.opsFor(wo.id).find((o) => o.seq === station.seq);
      if (op) {
        E.try('op.confirm', {
          woOpId: op.id, goodQty: result === 'PASS' ? 1 : 0,
          scrapQty: scrap ? 1 : 0, reworkQty: result === 'FAIL' && !scrap ? 1 : 0,
          durationMin: cycle ? cycle / 60 : undefined, defectCode: defectCode || null, source: 'TERMINAL'
        });
      }
    }
    if (meas && value != null) {
      // feed the SPC stream with a subgroup every five units
      const key = station.id + ':' + meas.ch.code;
      T.spcBuf = T.spcBuf || {};
      (T.spcBuf[key] = T.spcBuf[key] || []).push(value);
      if (T.spcBuf[key].length >= 5) {
        E.try('spc.sample', { charCode: meas.ch.code, lineId: station.lineId, values: T.spcBuf[key].splice(0, 5), woId: wo ? wo.id : null });
      }
    }
    T.counters[result === 'PASS' ? 'pass' : 'fail']++;
    T.log.unshift({ at: Date.now(), serial: unit.serialNo, result, note: defectCode || (meas ? meas.ch.code + ' ' + value : '') });
    T.unitId = null;
    H.toast({ kind: result === 'PASS' ? 'ok' : 'error', title: unit.serialNo + ' — ' + result, msg: station.opCode + (defectCode ? ' · ' + defectCode : '') });
    App.render();
  }

  MES.actions['term-pass'] = function () {
    const station = DB.get('stations', T.stationId);
    const meas = measurementFor(station);
    if (meas) {
      const input = document.getElementById('meas-input');
      const v = input ? Number(input.value) : meas.value;
      if (isNaN(v)) return H.err('Enter a measurement first');
      if (v < meas.ch.lsl || v > meas.ch.usl) {
        return H.confirm({
          title: 'Reading is out of specification',
          message: `${meas.ch.name} = ${v} ${meas.ch.uom} is outside ${meas.ch.lsl}–${meas.ch.usl}. A unit cannot be passed on an out-of-spec reading.`,
          okText: 'Record as fail',
          onOk: () => MES.actions['term-fail']()
        });
      }
    }
    record('PASS', null, false);
  };

  MES.actions['term-fail'] = function () {
    const station = DB.get('stations', T.stationId);
    let defects = DB.all('defectCodes').filter((d) => d.opCode === station.opCode);
    if (!defects.length) defects = DB.all('defectCodes');
    H.modal({
      title: 'Record defect', size: 'narrow',
      subtitle: station.name,
      body: H.field({ label: 'Defect code', name: 'defectCode', type: 'select', options: defects.map((d) => ({ value: d.code, label: d.code + ' — ' + d.name + ' (' + d.severity.toLowerCase() + ')' })) })
        + H.field({ label: 'Disposition', name: 'disp', type: 'select', style: 'margin-top:12px', options: [{ value: 'REWORK', label: 'Send to repair cell (rework)' }, { value: 'SCRAP', label: 'Scrap the unit' }] })
        + H.field({ label: 'Comment', name: 'note', style: 'margin-top:12px' }),
      okText: 'Record failure',
      onOk: (d) => record('FAIL', d.defectCode, d.disp === 'SCRAP')
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
