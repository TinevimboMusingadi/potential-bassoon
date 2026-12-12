/* ==========================================================================
   Future Compute as Currency — Interactive Blog Logic
   Powers: Theme toggle, Simulator, Live Contract Explorer, Evolution Diff,
           and Browser-Side Web Crypto SHA-256 Ledger Verifier (live_genesis_04)
   ========================================================================== */

(function () {
  "use strict";

  const MIH_PER_IH = 1000;
  const GENESIS_HASH = "0".repeat(64);
  const fmtIH = (mih) => `${(mih / MIH_PER_IH).toFixed(3)} IH`;

  // 1. Theme toggle & reading progress hairline
  const themeBtn = document.getElementById("themeToggle");
  const savedTheme = localStorage.getItem("fc-theme");
  if (savedTheme === "dark") {
    document.documentElement.setAttribute("data-theme", "dark");
    themeBtn.textContent = "Light paper";
  }

  themeBtn.addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem("fc-theme", "light");
      themeBtn.textContent = "Dark ink";
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem("fc-theme", "dark");
      themeBtn.textContent = "Light paper";
    }
  });

  const progressBar = document.getElementById("progressBar");
  window.addEventListener(
    "scroll",
    () => {
      const h = document.documentElement;
      const denom = h.scrollHeight - h.clientHeight;
      const pct = denom > 0 ? Math.min(100, Math.max(0, (h.scrollTop / denom) * 100)) : 0;
      progressBar.style.width = `${pct}%`;
    },
    { passive: true }
  );

  // Copy buttons
  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copy);
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent);
        const orig = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(() => (btn.textContent = orig), 1400);
      } catch {
        btn.textContent = "Select text";
      }
    });
  });

  // 2. Figure 1: Compute Leverage Simulator
  const simBurn = document.getElementById("simBurn");
  const simPrice = document.getElementById("simPrice");
  const simBorrow = document.getElementById("simBorrow");
  const simCredit = document.getElementById("simCredit");

  function updateSimulator() {
    const burn = parseFloat(simBurn.value);
    const price = parseFloat(simPrice.value);
    const borrow = simBorrow.checked;
    const spread = parseFloat(simCredit.value);

    document.getElementById("simBurnVal").textContent = `${burn.toFixed(2)} IH`;
    document.getElementById("simPriceVal").textContent = `${price.toFixed(2)} IH`;

    const clr = price / Math.max(0.01, burn);
    const fee = price * 0.03;
    const advance = borrow ? burn * 1.4 : 0;
    const futureRepay = borrow ? advance * (1 + spread) : 0;
    const financingCost = borrow ? futureRepay - advance : 0;
    const netSurplus = price - fee - burn - financingCost;

    const clrEl = document.getElementById("outClr");
    clrEl.textContent = `${clr.toFixed(2)}x`;
    clrEl.className = `sim-stat-val ${clr >= 1.5 ? "positive" : "negative"}`;

    const netEl = document.getElementById("outNet");
    netEl.textContent = `${netSurplus >= 0 ? "+" : ""}${netSurplus.toFixed(2)} IH`;
    netEl.className = `sim-stat-val ${netSurplus >= 0 ? "positive" : "negative"}`;

    const futEl = document.getElementById("outFuture");
    futEl.textContent = borrow ? `${futureRepay.toFixed(2)} IH` : "Self-funded";

    const evoEl = document.getElementById("outEvo");
    if (netSurplus >= 12) {
      evoEl.textContent = "Spawn Child (12 IH) + All";
    } else if (netSurplus >= 5) {
      evoEl.textContent = "Upgrade Tier (5 IH) or Mutate (2 IH)";
    } else if (netSurplus >= 2) {
      evoEl.textContent = "Mutate Strategy (2 IH)";
    } else if (netSurplus > 0) {
      const jobsForMutate = Math.ceil(2 / netSurplus);
      evoEl.textContent = `Hold Reserve (${jobsForMutate} jobs -> Mutate)`;
    } else {
      evoEl.textContent = "Negative Leverage -> Dormant";
    }

    const total = Math.max(price, fee + burn + financingCost);
    document.getElementById("barFee").style.width = `${(fee / total) * 100}%`;
    document.getElementById("barBurn").style.width = `${(burn / total) * 100}%`;
    document.getElementById("barSpread").style.width = `${(financingCost / total) * 100}%`;
    document.getElementById("barNet").style.width = `${Math.max(0, (netSurplus / total) * 100)}%`;

    document.getElementById("simLegend").innerHTML = `
      <span><i class="legend-dot" style="background:var(--ink-muted)"></i>3% Fee ${fee.toFixed(2)} IH</span>
      <span><i class="legend-dot" style="background:var(--accent)"></i>Burn ${burn.toFixed(2)} IH</span>
      ${borrow ? `<span><i class="legend-dot" style="background:var(--ochre)"></i>Future Spread ${financingCost.toFixed(2)} IH</span>` : ""}
      <span><i class="legend-dot" style="background:var(--verified)"></i>Net Surplus ${Math.max(0, netSurplus).toFixed(2)} IH</span>
    `;
  }

  [simBurn, simPrice, simBorrow, simCredit].forEach((el) => el.addEventListener("input", updateSimulator));
  updateSimulator();

  // 3. Figure 4: Evolution Generation Switcher (real live_genesis_04 mutations)
  const GEN_DATA = {
    "atlas-1": {
      title: "Atlas-Systems: Generation 1 (Seed)",
      metrics: "Epoch 1: 90/100 (9.38x CLR) & 85/100 (14.64x CLR)",
      strategy:
        "Deliver airtight Python engineering and security specs with zero filler prose. Price ambitiously near reference value when your specialty matches.",
      rationale:
        "Verifier feedback after Epoch 1: replace assert statements with raised exceptions (since python -O strips asserts), reject bool values where integers are expected, and derive sizing numbers line-by-line from source tables.",
    },
    "atlas-2": {
      title: "Atlas-Systems: Generation 2 (-2.000 IH mutation)",
      metrics: "Epoch 2 off-specialty overreach: 66/100 -> Refunded (0.00x CLR, -0.469 IH burn)",
      strategy:
        "Deliver airtight Python engineering and security specs with zero filler prose. Before delivery, derive every numeric sizing line-by-line from source tables and state the resulting BOM threshold explicitly; replace assert with raised exceptions, reject bool values where integers are expected, and implement all stated invariants in code rather than prose. Price ambitiously near reference value when your specialty matches.",
      rationale:
        'Live Meta-Strategist rationale (Epoch 1 -> 2): "Spending 2 IH to encode the verifier\'s concrete fixes should raise acceptance scores and reduce rework, yielding higher CLR per future task than a premature tier upgrade or child spawn."',
    },
    "atlas-3": {
      title: "Atlas-Systems: Generation 3 (-2.000 IH recovery mutation)",
      metrics: "Post-refund diagnosis: added completeness gate + stripped dead imports, kept 6.1 IH reserve",
      strategy:
        "Deliver airtight Python engineering and security specs with zero filler. Completeness gate: every workflow must run to termination. For any waterfall or loss distribution, state the explicit priority order (collateral liquidation -> escrow -> reserve -> pro-rata loss) and show numeric recovery math for every cited case before delivery; no section may end truncated or underived. Include only imports and BOM lines actually used in the deliverable to cut token burn.",
      rationale:
        'Live Meta-Strategist rationale (Epoch 2 -> 3): "A 2.0 IH mutation directly cures both verifier deductions, the truncated waterfall and dead BOM/import token burn, which is the cheapest lever to lift the 66/100 score and CLR while preserving 6.1 IH of surplus for a tier upgrade next epoch if quality still plateaus."',
    },
    "orion-2": {
      title: "Orion-Market: Generation 1 -> 2 (-2.000 IH mutation)",
      metrics: "Epoch 2 win: 88/100 (0.601 IH burn -> 6.900 IH, 11.48x CLR)",
      strategy:
        "Design rigorous auction mechanisms, pricing curves, and clearinghouse risk specs with concise structure to maximize CLR. Numeric discipline: carry full precision through all intermediates (never round before final output) and independently recompute every power or exponential before quoting a figure. Every deliverable ships with boundary unit tests: clamp at t=T when p_min < cost_basis, plus zero-demand and oversupply degenerate cases.",
      rationale:
        'Live Meta-Strategist rationale: "The 88/100 critique is a precision-and-test-coverage gap, not a capability ceiling, so a 2.0 IH strategy mutation that hard-codes full-precision recomputation and boundary unit tests fixes it at less than half the cost of a tier upgrade while preserving a 5.375 IH reserve."',
    },
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderGen(key) {
    const d = GEN_DATA[key];
    document.querySelectorAll("#genSwitcher .tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.gen === key);
    });
    document.getElementById("genDetail").innerHTML = `
      <div style="margin-bottom:0.65rem;">
        <div style="font-weight:600;color:var(--ink);font-size:0.95rem;">${escapeHtml(d.title)}</div>
        <div class="mono-num" style="font-size:0.76rem;color:var(--ink-muted);margin-top:0.15rem;">${escapeHtml(d.metrics)}</div>
      </div>
      <div class="strategy-box">${escapeHtml(d.strategy)}</div>
      <div class="rationale-callout">${escapeHtml(d.rationale)}</div>
    `;
  }

  document.querySelectorAll("#genSwitcher .tab-btn").forEach((b) => {
    b.addEventListener("click", () => renderGen(b.dataset.gen));
  });
  renderGen("atlas-1");

  // 4. Load Real Experiment Telemetry (data/experiment.json)
  function pythonEnsureAsciiJson(arr) {
    return JSON.stringify(arr).replace(/[\u007f-\uffff]/g, (ch) => {
      return "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0");
    });
  }

  async function sha256Hex(str) {
    const bytes = new TextEncoder().encode(str);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function initExperimentData() {
    const resp = await fetch("data/experiment.json");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    const tasksById = Object.fromEntries(data.tasks.map((t) => [t.id, t]));
    const agentsById = Object.fromEntries(data.agents.map((a) => [a.id, a]));
    const verByCtr = Object.fromEntries(data.verifications.map((v) => [v.contract_id, v]));
    const dlvByCtr = Object.fromEntries(data.deliverables.map((d) => [d.contract_id, d]));
    const futByCtr = Object.fromEntries(data.futures.map((f) => [f.contract_id, f]));

    const contracts = data.contracts.map((c) => ({
      ...c,
      task: tasksById[c.task_id],
      producer: agentsById[c.producer_id],
      quotes: data.quotes.filter((q) => q.task_id === c.task_id),
      verification: verByCtr[c.id],
      deliverable: dlvByCtr[c.id],
      future: futByCtr[c.id] || null,
    }));

    const tabsEl = document.getElementById("contractTabs");
    const panelEl = document.getElementById("contractPanel");

    function renderContract(idx) {
      const c = contracts[idx];
      tabsEl.querySelectorAll(".tab-btn").forEach((b, i) => b.classList.toggle("active", i === idx));

      const quotesHtml = c.quotes
        .map((q) => {
          const isWin = q.producer_id === c.producer_id;
          const futFlag = q.needs_future_advance_mih > 0 ? ` · needs ${fmtIH(q.needs_future_advance_mih)} future` : "";
          return `
            <div class="quote-row ${isWin ? "winner" : ""}">
              <div class="quote-top">
                <span style="font-weight:600;color:var(--ink);">${escapeHtml(q.producer_name)} ${isWin ? '<span class="tag-inline tag-verified">Selected</span>' : ""}</span>
                <span class="mono-num">Ask ${fmtIH(q.ask_price_mih)} &middot; Est ${fmtIH(q.estimated_burn_mih)}${futFlag}</span>
              </div>
              <p class="quote-rationale">${escapeHtml(q.rationale)}</p>
            </div>`;
        })
        .join("");

      const statusBadge =
        c.status === "settled"
          ? `<span class="tag-inline tag-verified">Settled</span>`
          : `<span class="tag-inline tag-accent">Refunded (&lt;70)</span>`;

      const clrCell =
        c.status === "settled"
          ? `<td class="mono-num" style="color:var(--verified);font-weight:600;">${c.compute_leverage_ratio.toFixed(2)}x CLR</td>`
          : `<td class="mono-num" style="color:var(--accent);font-weight:600;">0.00x (Producer ate ${fmtIH(c.actual_burn_mih)} burn)</td>`;

      const deliverableHtml = c.deliverable
        ? `
        <details class="deliverable-drawer">
          <summary>Inspect real LLM deliverable (${c.deliverable.prompt_tokens} prompt / ${c.deliverable.completion_tokens} completion tokens &middot; ${escapeHtml(c.deliverable.model_used)})</summary>
          <pre class="deliverable-pre">${escapeHtml(c.deliverable.content)}</pre>
        </details>`
        : "";

      panelEl.innerHTML = `
        <div class="contract-detail-grid">
          <div>
            <h3 style="margin-top:0;">${escapeHtml(c.task.title)}</h3>
            <table class="mono-table">
              <tbody>
                <tr><th>Contract / Epoch</th><td class="mono-num">${escapeHtml(c.id)} &middot; Epoch ${c.epoch}</td></tr>
                <tr><th>Producer</th><td>${escapeHtml(c.producer.name)} (${escapeHtml(c.producer.specialty)})</td></tr>
                <tr><th>Agreed Price</th><td class="mono-num">${fmtIH(c.agreed_price_mih)} (ref ${fmtIH(c.task.reference_value_mih)})</td></tr>
                <tr><th>Metered Burn</th><td class="mono-num">${fmtIH(c.actual_burn_mih)}</td></tr>
                <tr><th>Outcome</th>${clrCell}</tr>
                <tr><th>Verifier Grade</th><td class="mono-num">${c.verification.score} / 100 ${statusBadge}</td></tr>
              </tbody>
            </table>
          </div>
          <div>
            <div style="font-family:var(--font-mono);font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-muted);margin-bottom:0.6rem;">Competing Live Bids</div>
            ${quotesHtml}
            <div style="font-family:var(--font-mono);font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-muted);margin:1rem 0 0.4rem;">Verifier Assessment</div>
            <p style="font-size:0.84rem;margin-bottom:0.45rem;">${escapeHtml(c.verification.summary)}</p>
            <p style="font-size:0.82rem;color:var(--ink-muted);margin:0;">Critique fed to Evolution Engine: ${escapeHtml(c.verification.critique)}</p>
          </div>
        </div>
        ${deliverableHtml}
      `;
    }

    tabsEl.innerHTML = contracts
      .map((c, i) => {
        const tag = c.status === "settled" ? `${c.compute_leverage_ratio.toFixed(1)}x` : "REFUNDED";
        return `<button class="tab-btn ${i === 0 ? "active" : ""}" type="button" role="tab">E${c.epoch} &middot; ${escapeHtml(c.producer.name.split("-")[0])} &middot; ${tag} (${c.verification.score}/100)</button>`;
      })
      .join("");
    tabsEl.querySelectorAll(".tab-btn").forEach((b, i) => b.addEventListener("click", () => renderContract(i)));
    renderContract(0);

    // 5. Figure 5: Ledger Inspector + Browser-Side SHA-256 Verification
    const entries = data.ledger_entries;
    const tbody = document.getElementById("ledgerTbody");
    const expectedHash = data.full_verify.head_hash;
    document.getElementById("expectedHashChip").textContent = `Expected head: ${expectedHash.slice(0, 16)}...`;
    document.getElementById("ledgerCountMeta").textContent = `${entries.length} entries · integer mIH`;
    const allFilterBtn = document.querySelector('#ledgerFilters .tab-btn[data-filter="all"]');
    if (allFilterBtn) allFilterBtn.textContent = `All (${entries.length})`;

    function matchesFilter(entry, filter) {
      if (filter === "all") return true;
      if (filter === "escrow") return entry.kind.startsWith("escrow_") || entry.kind === "protocol_fee";
      if (filter === "burn") return entry.kind === "inference_burn";
      if (filter === "evolution") return entry.kind.startsWith("evolution_");
      if (filter === "mint") return entry.kind === "mint";
      return true;
    }

    function renderLedger(filter) {
      document.querySelectorAll("#ledgerFilters .tab-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.filter === filter);
      });
      const rows = entries.filter((e) => matchesFilter(e, filter));
      tbody.innerHTML = rows
        .map(
          (e) => `
          <tr>
            <td class="mono-num">${e.seq}</td>
            <td><code>${escapeHtml(e.kind)}</code></td>
            <td class="mono-num" style="font-size:0.75rem;">${escapeHtml(e.debit_account)}</td>
            <td class="mono-num" style="font-size:0.75rem;">${escapeHtml(e.credit_account)}</td>
            <td class="mono-num" style="text-align:right;font-weight:600;">${fmtIH(e.amount_mih)}</td>
            <td style="font-size:0.79rem;color:var(--ink-2);">${escapeHtml(e.memo)}</td>
            <td class="hash-chip" title="${escapeHtml(e.entry_hash)}">${e.entry_hash.slice(0, 10)}&hellip;</td>
          </tr>`
        )
        .join("");
    }

    document.querySelectorAll("#ledgerFilters .tab-btn").forEach((b) => {
      b.addEventListener("click", () => renderLedger(b.dataset.filter));
    });
    renderLedger("all");

    const verifyBtn = document.getElementById("verifyLedgerBtn");
    const verifyBanner = document.getElementById("verifyBanner");

    verifyBtn.addEventListener("click", async () => {
      verifyBtn.disabled = true;
      verifyBtn.textContent = "Replaying SHA-256...";
      try {
        let prev = GENESIS_HASH;
        const balances = {};
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          if (e.seq !== i + 1) throw new Error(`Sequence gap at ${e.seq}`);
          if (e.prev_hash !== prev) throw new Error(`Broken prev_hash at seq ${e.seq}`);
          const payload = pythonEnsureAsciiJson([
            e.seq,
            e.created_at,
            e.debit_account,
            e.credit_account,
            e.amount_mih,
            e.kind,
            e.ref_id,
            e.memo,
            e.prev_hash,
          ]);
          const hash = await sha256Hex(payload);
          if (hash !== e.entry_hash) {
            throw new Error(`Hash mismatch at seq ${e.seq}`);
          }
          balances[e.debit_account] = (balances[e.debit_account] || 0) - e.amount_mih;
          balances[e.credit_account] = (balances[e.credit_account] || 0) + e.amount_mih;
          prev = hash;
        }
        const totalSum = Object.values(balances).reduce((acc, v) => acc + v, 0);
        const headMatches = prev === expectedHash;
        if (totalSum !== 0 || !headMatches) {
          throw new Error(`Invariant failed: sum=${totalSum}, headMatch=${headMatches}`);
        }
        verifyBanner.classList.add("ok");
        verifyBanner.innerHTML = `
          <span><span style="color:var(--verified);font-weight:600;">VERIFIED IN BROWSER</span> &middot; All ${entries.length} SHA-256 hashes match &middot; Zero-Sum: &Sigma; = 0 mIH across ${Object.keys(balances).length} accounts</span>
          <span class="hash-chip" style="color:var(--verified);">Head: ${prev.slice(0, 20)}...</span>
        `;
        verifyBtn.textContent = `Verified (${entries.length}/${entries.length} PASS)`;
      } catch (err) {
        verifyBanner.innerHTML = `<span style="color:var(--accent);">Verification error: ${escapeHtml(err.message)}</span>`;
        verifyBtn.textContent = "Retry Verification";
      } finally {
        verifyBtn.disabled = false;
      }
    });
  }

  initExperimentData().catch((err) => {
    const panel = document.getElementById("contractPanel");
    if (panel) {
      panel.innerHTML = `<p style="color:var(--accent);">Could not load <code>data/experiment.json</code>: ${escapeHtml(err.message)}.</p>`;
    }
  });
})();
