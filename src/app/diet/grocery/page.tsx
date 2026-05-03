"use client";

import { useState, useEffect } from "react";
import styles from "./page.module.css";

interface GroceryItem {
  ingredient: string; amount: string; unit: string;
  category: string; checked: boolean; estimatedPrice?: number;
}

const CATEGORY_ICONS: Record<string, string> = {
  produce: "🥬", protein: "🥩", dairy: "🥛",
  grains: "🌾", pantry: "🫙", frozen: "🧊", other: "📦",
};

const CAT_ORDER = ["produce", "protein", "dairy", "grains", "pantry", "frozen", "other"];

const BUDGET_LABELS: Record<string, string> = {
  budget: "💰 Budget", medium: "⚖️ Medium", premium: "🌟 Premium"
};

export default function GroceryPage() {
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [weekLabel, setWeekLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [estimatedCost, setEstimatedCost] = useState<number | null>(null);
  const [budgetMode, setBudgetMode] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    const d = new Date(now);
    d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const w1 = new Date(d.getFullYear(), 0, 4);
    const wn = Math.round(((d.getTime() - w1.getTime()) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7) + 1;
    const wl = `${d.getFullYear()}-W${String(wn).padStart(2, "0")}`;
    setWeekLabel(wl);

    fetch(`/api/diet/plan?week=${wl}`).then(async (r) => {
      if (r.ok) {
        const data = await r.json();
        const list = Array.isArray(data.groceryList) ? data.groceryList : [];
        setItems(list);
        setEstimatedCost(data.estimatedCost ?? null);
        setBudgetMode(data.budgetMode ?? null);
      }
      setLoading(false);
    });
  }, []);

  const toggle = (idx: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const grouped: Record<string, Array<{ item: GroceryItem; idx: number }>> = {};
  items.forEach((item, idx) => {
    const cat = item.category ?? "other";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push({ item, idx });
  });

  const total = items.length;
  const checkedCount = checked.size;
  const hasPrices = items.some((i) => i.estimatedPrice != null && i.estimatedPrice > 0);

  // Budget calculations
  const totalCost = hasPrices
    ? items.reduce((s, i) => s + (i.estimatedPrice ?? 0), 0)
    : (estimatedCost ?? 0);
  const remainingCost = hasPrices
    ? items.reduce((s, i, idx) => (!checked.has(idx) ? s + (i.estimatedPrice ?? 0) : s), 0)
    : null;

  const catSubtotals: Record<string, number> = {};
  if (hasPrices) {
    items.forEach((item, idx) => {
      const cat = item.category ?? "other";
      catSubtotals[cat] = (catSubtotals[cat] ?? 0) + (item.estimatedPrice ?? 0);
    });
  }

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>🛒 Grocery List</h1>
          <p className="page-subtitle">
            {weekLabel} · {checkedCount}/{total} items checked
            {budgetMode && <> · <span style={{ color: "var(--accent)" }}>{BUDGET_LABELS[budgetMode] ?? budgetMode}</span></>}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setChecked(new Set())}>Clear All</button>
          <button className="btn btn-secondary btn-sm"
            onClick={() => setChecked(new Set(items.map((_, i) => i)))}>Check All</button>
        </div>
      </div>

      <div className="page-content">
        {/* Budget card */}
        {(hasPrices || estimatedCost) && (
          <div className={`card animate-fade-in-up ${styles.budgetCard}`}>
            <div className={styles.budgetGrid}>
              <div className={styles.budgetStat}>
                <div className={styles.budgetStatValue}>${totalCost.toFixed(2)}</div>
                <div className={styles.budgetStatLabel}>Estimated Total</div>
              </div>
              {remainingCost !== null && (
                <div className={styles.budgetStat}>
                  <div className={styles.budgetStatValue} style={{ color: "var(--accent)" }}>
                    ${remainingCost.toFixed(2)}
                  </div>
                  <div className={styles.budgetStatLabel}>Still to Buy</div>
                </div>
              )}
              {remainingCost !== null && (
                <div className={styles.budgetStat}>
                  <div className={styles.budgetStatValue} style={{ color: "var(--text-muted)" }}>
                    ${(totalCost - remainingCost).toFixed(2)}
                  </div>
                  <div className={styles.budgetStatLabel}>Collected</div>
                </div>
              )}
              <div className={styles.budgetStat}>
                <div className={styles.budgetStatValue} style={{ fontSize: 16 }}>
                  {budgetMode === "budget" ? "💰" : budgetMode === "premium" ? "🌟" : "⚖️"}{" "}
                  {budgetMode ? budgetMode.charAt(0).toUpperCase() + budgetMode.slice(1) : "—"}
                </div>
                <div className={styles.budgetStatLabel}>Budget Mode</div>
              </div>
            </div>
            {/* Cost per day */}
            {totalCost > 0 && (
              <div className={styles.budgetPerDay}>
                ≈ ${(totalCost / 7).toFixed(2)} / day · ${(totalCost / 21).toFixed(2)} / meal
              </div>
            )}
          </div>
        )}

        {/* Progress */}
        <div className={styles.progressCard}>
          <div className={styles.progressHeader}>
            <span className={styles.progressText}>Shopping Progress</span>
            <span className={styles.progressCount}>{checkedCount} of {total}</span>
          </div>
          <div className="stat-bar" style={{ height: 8, marginTop: 8 }}>
            <div
              className="stat-bar-fill"
              style={{
                width: `${total > 0 ? (checkedCount / total) * 100 : 0}%`,
                background: checkedCount === total && total > 0 ? "var(--accent)" : "var(--cyan)",
              }}
            />
          </div>
          {checkedCount === total && total > 0 && (
            <div className={styles.doneMessage}>✓ All items collected! You&apos;re ready to cook.</div>
          )}
        </div>

        {loading ? (
          <div className="empty-state"><div className="spinner" style={{ width: 32, height: 32 }} /></div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">🛒</div>
            <h3>No grocery list yet</h3>
            <p>Generate a meal plan first and your grocery list will appear here.</p>
            <a href="/diet" className="btn btn-primary">Go to Diet Plan</a>
          </div>
        ) : (
          <div className={styles.groceryGrid}>
            {CAT_ORDER.filter((cat) => grouped[cat]?.length).map((cat) => (
              <div key={cat} className="card animate-fade-in-up">
                <div className="card-header">
                  <span className="card-title">
                    {CATEGORY_ICONS[cat]} {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {hasPrices && catSubtotals[cat] > 0 && (
                      <span style={{ fontSize: 12, color: "var(--accent)", fontWeight: 600 }}>
                        ${catSubtotals[cat].toFixed(2)}
                      </span>
                    )}
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      {grouped[cat].filter(({ idx }) => checked.has(idx)).length}/{grouped[cat].length}
                    </span>
                  </div>
                </div>
                <ul className={styles.itemList}>
                  {grouped[cat].map(({ item, idx }) => (
                    <li
                      key={idx}
                      className={`${styles.item}${checked.has(idx) ? ` ${styles.itemChecked}` : ""}`}
                      onClick={() => toggle(idx)}
                    >
                      <div className={`${styles.checkbox}${checked.has(idx) ? ` ${styles.checkboxChecked}` : ""}`}>
                        {checked.has(idx) && <span>✓</span>}
                      </div>
                      <div className={styles.itemContent}>
                        <span className={styles.itemName}>{item.ingredient}</span>
                        <span className={styles.itemAmount}>{item.amount} {item.unit}</span>
                      </div>
                      {item.estimatedPrice != null && item.estimatedPrice > 0 && (
                        <span className={styles.itemPrice}>${item.estimatedPrice.toFixed(2)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
