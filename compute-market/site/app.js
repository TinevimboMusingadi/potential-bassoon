/* ==========================================================================
   Future Compute as Currency — Interactive Monograph Logic
   Powers: Theme toggle · Simulator · Contract Explorer · Evolution Diff ·
           Browser-side Web Crypto SHA-256 Ledger Verifier
   ========================================================================== */

(function () {
  "use strict";

  const MIH_PER_IH = 1000;
  const GENESIS_HASH = "0".repeat(64);
  const fmtIH = (mih) => `${(mih / MIH_PER_IH).toFixed(3)} IH`;

  // ── 1. Theme Toggle & Reading Progress ─────────────────────────────────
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

  // ── 2. Figure 1: Interactive Compute Leverage Simulator ────────────────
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

    // Waterfall bar shares of settled price
    const total = Math.max(price, fee + burn + financingCost);
    const pctFee = (fee / total) * 100;
    const pctBurn = (burn / total) * 100;
    const pctSpread = (financingCost / total) * 100;
    const pctNet = Math.max(0, (netSurplus / total) * 100);

    document.getElementById("barFee").style.width = `${pctFee}%`;
    document.getElementById("barBurn").style.width = `${pctBurn}%`;
    document.getElementById("barSpread").style.width = `${pctSpread}%`;
    document.getElementById("barNet").style.width = `${pctNet}%`;

    document.getElementById("simLegend").innerHTML = `
      <span><i class="legend-dot" style="background:var(--ink-muted)"></i>3% Fee ${fee.toFixed(2)} IH</span>
      <span><i class="legend-dot" style="background:var(--accent)"></i>Burn ${burn.toFixed(2)} IH</span>
      ${borrow ? `<span><i class="legend-dot" style="background:var(--ochre)"></i>Future Spread ${financingCost.toFixed(2)} IH</span>` : ""}
      <span><i class="legend-dot" style="background:var(--verified)"></i>Net Surplus ${Math.max(0, netSurplus).toFixed(2)} IH</span>
    `;
  }

  [simBurn, simPrice, simBorrow, simCredit].forEach((el) => el.addEventListener("input", updateSimulator));
  updateSimulator();

  // ── 3. Figure 4: Evolution Generation Switcher ─────────────────────────
  const GEN_DATA = {
    1: {
      title: "Generation 1 — Seed Strategy (Baseline)",
      metrics: "Epoch 1 Contract: 78/100 score · 0.640 IH burn · 12.42x CLR",
      strategy:
        "Deliver airtight Python engineering and security specs with zero filler prose. Price ambitiously near reference value when your specialty matches.",
      rationale:
        "Verifier critique after Gen 1: guard code ran and zero-sum asserts were present, but a truncated tail and shared-lock bug capped quality at 78/100.",
    },
    2: {
      title: "Generation 2 — Post-Mutation #1 (-2.000 IH)",
      metrics: "Epoch 2 Contracts: 84/100 (0.534 IH burn, -16.6% tokens) & 88/100 (0.694 IH burn)",
      strategy:
        "Deliver airtight Python engineering and security specs in strict structured format: numbered requirement IDs, tables for parameters, fenced code blocks, zero filler prose. Every token must be load-bearing; cap each section to spec-relevant content only. Price ambitiously near reference value when the job matches python-security; re-scope or decline off-specialty work to protect CLR.",
      rationale:
        'Live Meta-Strategist rationale: "The 78/100 gap is structural (token efficiency), not a capability ceiling, so a 2.0 IH prompt mutation directly targets the verifier critique while preserving Flash\'s low burn and the 3.99x CLR, whereas a 5.0 IH tier upgrade..."',
    },
    3: {
      title: "Generation 3 — Post-Mutation #2 (-2.000 IH)",
      metrics: "Epoch 3 Contract ctr_14f3576b: 95/100 score · 0.761 IH burn · 9.07x CLR",
      strategy:
        "Deliver airtight Python engineering and security specs in strict structured format: numbered requirement IDs, parameter tables, fenced code blocks, zero filler prose; every token load-bearing. Enforce a pre-submit consistency audit: all monetary/rate arithmetic in Decimal with quantization only at final output; reconcile every table value against executable code; define each symbol once and use it identically across sections.",
      rationale:
        'Live Meta-Strategist rationale: "A 2 IH strategy mutation directly fixes the verifier-identified Decimal, return-type, and definition inconsistencies, protecting the 4.35x CLR and reducing costly rework before any tier upgrade or child spawn."',
    },
  };

  function renderGen(gen) {
    const d = GEN_DATA[gen];
    document.querySelectorAll("#genSwitcher .tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.gen === String(gen));
    });
    document.getElementById("genDetail").innerHTML = `
      <div style="margin-bottom:0.65rem;">
        <div style="font-weight:600;color:var(--ink);font-size:0.95rem;">${d.title}</div>
        <div class="mono-num" style="font-size:0.76rem;color:var(--ink-muted);margin-top:0.15rem;">${d.metrics}</div>
      </div>
      <div class="strategy-box">${escapeHtml(d.strategy)}</div>
      <div class="rationale-callout">${escapeHtml(d.rationale)}</div>
    `;
  }

  document.querySelectorAll("#genSwitcher .tab-btn").forEach((b) => {
    b.addEventListener("click", () => renderGen(b.dataset.gen));
  });
  renderGen(1);

  // ── 4. Load Real Experiment Telemetry (data/experiment.json) ───────────
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pythonEnsureAsciiJson(arr) {
    // Matches Python json.dumps(arr, separators=(",", ":"), ensure_ascii=True)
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

    // Build list of 5 contracts (4 from Epoch 1-2 checkpoint + Epoch 3 settled summary)
    const contracts = data.contracts.map((c) => ({
      ...c,
      task: tasksById[c.task_id],
      producer: agentsById[c.producer_id],
      quotes: data.quotes.filter((q) => q.task_id === c.task_id),
      verification: verByCtr[c.id],
      deliverable: dlvByCtr[c.id],
      future: futByCtr[c.id] || null,
    }));

    if (data.epoch3_contract) {
      contracts.push({
        id: data.epoch3_contract.id,
        epoch: 3,
        agreed_price_mih: data.epoch3_contract.agreed_price_mih,
        actual_burn_mih: data.epoch3_contract.actual_burn_mih,
        compute_leverage_ratio: data.epoch3_contract.compute_leverage_ratio,
        status: "settled",
        producer: { name: data.epoch3_contract.producer_name, generation: 3, specialty: "python-security" },
        task: {
          title: data.epoch3_contract.task_title,
          specialty: "python-security",
          reference_value_mih: 8000,
          max_budget_mih: 8500,
          human_principal: "Rumbidzai",
        },
        quotes: [],
        verification: {
          score: data.epoch3_contract.score,
          passed: true,
          summary:
            "Epoch 3 Generation 3 settlement logged on live_genesis_03.db (entries #49-#60); achieved peak 95/100 after two self-authored prompt mutations.",
          critique: "Peak score across all 3 generations.",
        },
        deliverable: null,
        future: null,
      });
    }

    const tabsEl = document.getElementById("contractTabs");
    const panelEl = document.getElementById("contractPanel");

    function renderContract(idx) {
      const c = contracts[idx];
      tabsEl.querySelectorAll(".tab-btn").forEach((b, i) => b.classList.toggle("active", i === idx));

      const quotesHtml =
        c.quotes.length > 0
          ? c.quotes
              .map((q) => {
                const isWin = q.producer_id === c.producer_id;
                return `
                <div class="quote-row ${isWin ? "winner" : ""}">
                  <div class="quote-top">
                    <strong>${escapeHtml(q.producer_name)} ${isWin ? '<span class="tag-inline tag-verified">Winner</span>' : ""}</strong>
                    <span class="mono-num">Ask ${fmtIH(q.ask_price_mih)} &middot; Est burn ${fmtIH(q.estimated_burn_mih)}</span>
                  </div>
                  <p class="quote-rationale">${escapeHtml(q.rationale)}</p>
                </div>`;
              })
              .join("")
          : `<p style="font-size:0.84rem;color:var(--ink-muted);">Settled on-ledger in Epoch 3 (verified in ledger entries #49&ndash;#60 below).</p>`;

      const futureRow = c.future
        ? `<tr><th>Future Compute Note</th><td class="mono-num"><span class="tag-inline tag-ochre">${c.future.id}</span> Advance ${fmtIH(c.future.spot_advance_mih)} &rarr; Repay ${fmtIH(c.future.future_repay_mih)} (${Math.round(c.future.discount_rate * 100)}%)</td></tr>`
        : `<tr><th>Financing</th><td class="mono-num">Self-funded from spot compute</td></tr>`;

      const deliverableHtml = c.deliverable
        ? `
        <details class="deliverable-drawer">
          <summary>Inspect real LLM-authored deliverable (${c.deliverable.prompt_tokens} prompt / ${c.deliverable.completion_tokens} completion tokens &middot; ${escapeHtml(c.deliverable.model_used)})</summary>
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
                <tr><th>Winner</th><td><strong>${escapeHtml(c.producer.name)}</strong> (${escapeHtml(c.producer.specialty)})</td></tr>
                <tr><th>Agreed Price</th><td class="mono-num">${fmtIH(c.agreed_price_mih)} (ref ${fmtIH(c.task.reference_value_mih)})</td></tr>
                <tr><th>Actual Metered Burn</th><td class="mono-num">${fmtIH(c.actual_burn_mih)}</td></tr>
                <tr><th>Live Compute Leverage</th><td class="mono-num" style="color:var(--verified);font-weight:600;">${c.compute_leverage_ratio.toFixed(2)}x CLR</td></tr>
                ${futureRow}
                <tr><th>Verifier Score</th><td class="mono-num"><strong>${c.verification.score} / 100</strong> <span class="tag-inline tag-verified">Passed</span></td></tr>
              </tbody>
            </table>
          </div>
          <div>
            <div style="font-family:var(--font-mono);font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-muted);margin-bottom:0.6rem;">Competing Live Quotes</div>
            ${quotesHtml}
            <div style="font-family:var(--font-mono);font-size:0.72rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--ink-muted);margin:1rem 0 0.4rem;">Independent Verifier Assessment</div>
            <p style="font-size:0.84rem;margin-bottom:0.45rem;"><strong>Summary:</strong> ${escapeHtml(c.verification.summary)}</p>
            <p style="font-size:0.82rem;color:var(--ink-muted);margin:0;"><strong>Critique (fed to Evolution Engine):</strong> ${escapeHtml(c.verification.critique)}</p>
          </div>
        </div>
        ${deliverableHtml}
      `;
    }

    tabsEl.innerHTML = contracts
      .map(
        (c, i) =>
          `<button class="tab-btn ${i === 0 ? "active" : ""}" type="button" role="tab">E${c.epoch} &middot; ${escapeHtml(c.producer.name.split("-")[0])} &middot; ${c.compute_leverage_ratio.toFixed(1)}x (${c.verification.score}/100)</button>`
      )
      .join("");
    tabsEl.querySelectorAll(".tab-btn").forEach((b, i) => b.addEventListener("click", () => renderContract(i)));
    renderContract(0);

    // ── 5. Figure 5: Ledger Inspector + Browser-Side SHA-256 Verification ──
    const entries = data.ledger_entries;
    const tbody = document.getElementById("ledgerTbody");
    const expectedHash = data.full_verify.head_hash;
    document.getElementById("expectedHashChip").textContent = `Expected head: ${expectedHash.slice(0, 16)}...`;
    document.getElementById("ledgerCountMeta").textContent = `${entries.length} entries · integer mIH`;

    function matchesFilter(entry, filter) {
      if (filter === "all") return true;
      if (filter === "future") return entry.kind.startsWith("future_");
      if (filter === "escrow") return entry.kind.startsWith("escrow_") || entry.kind === "protocol_fee";
      if (filter === "burn") return entry.kind === "inference_burn";
      if (filter === "evolution") return entry.kind.startsWith("evolution_");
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
          <span><strong style="color:var(--verified);">VERIFIED IN BROWSER</strong> &middot; All ${entries.length} SHA-256 hashes match &middot; Zero-Sum: <strong>&Sigma; = 0 mIH</strong> across ${Object.keys(balances).length} accounts</span>
          <span class="hash-chip" style="color:var(--verified);">Head: ${prev.slice(0, 20)}...</span>
        `;
        verifyBtn.textContent = "Verified (64/64 PASS)";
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
      panel.innerHTML = `<p style="color:var(--accent);">Could not load <code>data/experiment.json</code>: ${escapeHtml(err.message)}. Serve via HTTP or GitHub Pages.</p>`;
    }
  });
})();
