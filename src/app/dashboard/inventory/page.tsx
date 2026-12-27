"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { treasuryFetch } from "@/lib/treasuryClient";
import {
  collection,
  onSnapshot,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  increment,
} from "firebase/firestore";
import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import styles from "./inventory.module.css";
import {
  Plus,
  Minus,
  AlertTriangle,
  LayoutGrid,
  Table,
  Cpu,
  X,
  Layers,
} from "lucide-react";
import {
  isLowStockItem,
  normalizeCheckout,
  normalizeInventoryCategory,
  normalizeInventoryItem,
  RelationalCheckout,
  RelationalInventoryItem,
  STANDARD_INVENTORY_CATEGORIES,
} from "@/lib/portalRelations";
import type { BomsPayload, InventoryAllocation } from "@/lib/bomTypes";

export default function InventoryDashboard() {
  const { user, role, canManage } = useAuth();
  const canEditStore = role === "admin" || canManage("manage_store");

  const [inventory, setInventory] = useState<RelationalInventoryItem[]>([]);
  const [checkouts, setCheckouts] = useState<RelationalCheckout[]>([]);
  const [allocations, setAllocations] = useState<InventoryAllocation[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [viewMode, setViewMode] = useState<"grid" | "ledger">("ledger");
  const [showAddForm, setShowAddForm] = useState(false);

  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const flash = (text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast(null), 3500);
  };

  // Breakdown modal for "In Projects / Borrowed"
  const [breakdownItem, setBreakdownItem] = useState<RelationalInventoryItem | null>(null);

  // Add Part Form (Admin / Store Manager)
  const [newPartName, setNewPartName] = useState("");
  const [newPartCategory, setNewPartCategory] = useState("Microcontrollers");
  const [newPartPrice, setNewPartPrice] = useState(0);
  const [newPartQty, setNewPartQty] = useState(1);
  const [newPartThreshold, setNewPartThreshold] = useState(0);
  const [newPartSpecs, setNewPartSpecs] = useState("");
  const [isAddingPart, setIsAddingPart] = useState(false);

  // Quick Part Request Modal (for members)
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [reqPartName, setReqPartName] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [isSubmittingReq, setIsSubmittingReq] = useState(false);

  const loadAllocations = useCallback(async () => {
    if (!user) return;
    try {
      const res = await treasuryFetch<BomsPayload>("/api/boms");
      setAllocations((res.allocations || []).filter((a) => a.status === "in_project"));
    } catch {
      // Non-fatal; checkouts still render
    }
  }, [user]);

  useEffect(() => {
    const unsubInventory = onSnapshot(collection(db, "inventory"), (snapshot) => {
      setInventory(snapshot.docs.map((d) => normalizeInventoryItem({ id: d.id, ...d.data() })));
    });
    const unsubCheckouts = onSnapshot(collection(db, "checkouts"), (snapshot) => {
      setCheckouts(snapshot.docs.map((d) => normalizeCheckout({ id: d.id, ...d.data() })));
    });
    loadAllocations();

    return () => {
      unsubInventory();
      unsubCheckouts();
    };
  }, [loadAllocations]);

  // Aggregate active allocations & checkouts per inventory item id
  const allocatedByItem = useMemo(() => {
    const map = new Map<string, { inProjects: number; borrowed: number; allocList: InventoryAllocation[]; checkoutList: RelationalCheckout[] }>();
    for (const alloc of allocations) {
      if (alloc.status !== "in_project") continue;
      const net = Math.max(0, alloc.quantity_allocated - alloc.quantity_returned);
      if (net <= 0) continue;
      const cur = map.get(alloc.inventory_item_id) || { inProjects: 0, borrowed: 0, allocList: [], checkoutList: [] };
      cur.inProjects += net;
      cur.allocList.push(alloc);
      map.set(alloc.inventory_item_id, cur);
    }
    for (const co of checkouts) {
      if (!co.partId) continue;
      const cur = map.get(co.partId) || { inProjects: 0, borrowed: 0, allocList: [], checkoutList: [] };
      cur.borrowed += Number(co.quantity || 1);
      cur.checkoutList.push(co);
      map.set(co.partId, cur);
    }
    return map;
  }, [allocations, checkouts]);

  const handleAddPart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditStore || !newPartName.trim()) return;

    setIsAddingPart(true);
    try {
      const existingPart = inventory.find(
        (p) => p.name.trim().toLowerCase() === newPartName.trim().toLowerCase()
      );

      if (existingPart) {
        await updateDoc(doc(db, "inventory", existingPart.id), {
          quantity: increment(newPartQty),
          price: newPartPrice > 0 ? newPartPrice : existingPart.price,
          minThreshold: Math.max(0, newPartThreshold),
          category: normalizeInventoryCategory(newPartCategory),
          ...(newPartSpecs ? { specs: newPartSpecs.trim() } : {}),
        });
        flash(`Updated ${existingPart.name} (+${newPartQty} on shelf).`);
      } else {
        await addDoc(collection(db, "inventory"), {
          name: newPartName.trim(),
          category: normalizeInventoryCategory(newPartCategory),
          price: newPartPrice,
          quantity: newPartQty,
          minThreshold: Math.max(0, newPartThreshold),
          specs: newPartSpecs.trim(),
          addedBy: user?.uid,
          addedAt: serverTimestamp(),
        });
        flash(`Added ${newPartName.trim()} to inventory.`);
      }

      setNewPartName("");
      setNewPartPrice(0);
      setNewPartQty(1);
      setNewPartThreshold(0);
      setNewPartSpecs("");
      setShowAddForm(false);
    } catch (error) {
      console.error("Error adding part:", error);
      flash("Failed to add component.", true);
    } finally {
      setIsAddingPart(false);
    }
  };

  const handleUpdateQuantity = async (id: string, delta: number, currentQty: number) => {
    if (!canEditStore) return;
    const newQty = currentQty + delta;
    if (newQty < 0) return;
    try {
      await updateDoc(doc(db, "inventory", id), { quantity: newQty });
    } catch {
      flash("Failed to update quantity.", true);
    }
  };

  const handleUpdateMinAlert = async (id: string, val: number) => {
    if (!canEditStore) return;
    try {
      await updateDoc(doc(db, "inventory", id), { minThreshold: Math.max(0, Math.floor(val)) });
      flash("Minimum stock alert updated.");
    } catch {
      flash("Failed to update alert threshold.", true);
    }
  };

  const handleDeletePart = async (item: RelationalInventoryItem) => {
    if (!canEditStore) return;
    if (!window.confirm(`Remove "${item.name}" from inventory?`)) return;
    try {
      await deleteDoc(doc(db, "inventory", item.id));
      flash(`Removed ${item.name}.`);
    } catch {
      flash("Failed to delete component.", true);
    }
  };

  const handleQuickRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqPartName.trim()) return;
    setIsSubmittingReq(true);
    try {
      await addDoc(collection(db, "partRequests"), {
        partName: reqPartName.trim(),
        reason: reqReason.trim() || "Requested from Inventory",
        requestedBy: user?.email || "Member",
        uid: user?.uid || null,
        status: "pending",
        requestedAt: serverTimestamp(),
      });
      setReqPartName("");
      setReqReason("");
      setShowRequestModal(false);
      flash("Part request sent. For project purchases, add items to a Project BOM.");
    } catch {
      flash("Failed to submit request.", true);
    } finally {
      setIsSubmittingReq(false);
    }
  };

  const lowStockItems = useMemo(() => inventory.filter((i) => isLowStockItem(i)), [inventory]);

  const categories = useMemo(() => {
    const cats = new Set<string>(STANDARD_INVENTORY_CATEGORIES);
    inventory.forEach((item) => {
      if (item.category) cats.add(normalizeInventoryCategory(item.category));
    });
    const list = ["All"];
    if (lowStockItems.length > 0) list.push("Low Stock");
    return [...list, ...Array.from(cats)];
  }, [inventory, lowStockItems.length]);

  const filteredInventory = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return inventory
      .filter((item) => {
        const matchesSearch =
          !q ||
          item.name.toLowerCase().includes(q) ||
          (item.specs || "").toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q);
        if (selectedCategory === "All") return matchesSearch;
        if (selectedCategory === "Low Stock") return matchesSearch && isLowStockItem(item);
        return matchesSearch && normalizeInventoryCategory(item.category) === selectedCategory;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [inventory, searchQuery, selectedCategory]);

  const activeBreakdown = breakdownItem ? allocatedByItem.get(breakdownItem.id) : null;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Lab Inventory</h1>
          <p className={styles.subtitle}>
            Track shelf stock, parts deployed in projects, and checked-out gear.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {canEditStore && (
            <button onClick={() => setShowAddForm((cur) => !cur)} className={styles.addComponentButton}>
              <Plus size={15} />
              {showAddForm ? "Close Form" : "Add Component"}
            </button>
          )}
          <button type="button" onClick={() => setShowRequestModal(true)} className={styles.backBtn}>
            <Plus size={15} /> Request Part
          </button>
          <div style={{ display: "inline-flex", background: "#fff", border: "1px solid #dfd7cc", borderRadius: 8, padding: 2, gap: 2 }}>
            <button
              type="button"
              onClick={() => setViewMode("ledger")}
              style={{
                padding: "0.38rem 0.65rem",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                fontSize: "0.78rem",
                fontWeight: 700,
                background: viewMode === "ledger" ? "#84243a" : "transparent",
                color: viewMode === "ledger" ? "#fff" : "#6f665e",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
              }}
            >
              <Table size={14} /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              style={{
                padding: "0.38rem 0.65rem",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                fontSize: "0.78rem",
                fontWeight: 700,
                background: viewMode === "grid" ? "#84243a" : "transparent",
                color: viewMode === "grid" ? "#fff" : "#6f665e",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.3rem",
              }}
            >
              <LayoutGrid size={14} /> Cards
            </button>
          </div>
          <Link href="/dashboard/bom" className={styles.backBtn}>
            <Layers size={15} /> Project BOM
          </Link>
          <Link href="/dashboard/checkout" className={styles.backBtn}>
            <Cpu size={15} /> Checkout
          </Link>
        </div>
      </div>

      {toast && (
        <div className={`${styles.toast} ${toast.error ? styles.toastError : ""}`}>{toast.text}</div>
      )}

      {lowStockItems.length > 0 && (
        <div
          style={{
            background: "#fffbeb",
            border: "1px solid #fcd34d",
            borderRadius: 10,
            padding: "0.8rem 1rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <AlertTriangle size={18} color="#9c6f18" />
            <span style={{ fontSize: "0.85rem", color: "#78350f", fontWeight: 700 }}>
              {lowStockItems.length} item(s) at or below minimum alert threshold
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedCategory("Low Stock")}
            style={{ padding: "0.35rem 0.7rem", background: "#9c6f18", color: "#fff", border: "none", borderRadius: 6, fontSize: "0.76rem", fontWeight: 700, cursor: "pointer" }}
          >
            Show Low Stock
          </button>
        </div>
      )}

      {canEditStore && showAddForm && (
        <div className={styles.formCard}>
          <h2 className={styles.formTitle}>Add Component</h2>
          <form onSubmit={handleAddPart}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Component Name *</label>
                <input
                  type="text"
                  required
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  className={styles.formInput}
                  placeholder="Component name"
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Category</label>
                <select value={newPartCategory} onChange={(e) => setNewPartCategory(e.target.value)} className={styles.formInput}>
                  {STANDARD_INVENTORY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Unit Price (BDT)</label>
                <input
                  type="number"
                  min="0"
                  value={newPartPrice}
                  onChange={(e) => setNewPartPrice(parseFloat(e.target.value) || 0)}
                  className={styles.formInput}
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Shelf Qty</label>
                <input
                  type="number"
                  min="0"
                  value={newPartQty}
                  onChange={(e) => setNewPartQty(parseInt(e.target.value, 10) || 0)}
                  className={styles.formInput}
                />
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Min Alert (0 = off)</label>
                <input
                  type="number"
                  min="0"
                  value={newPartThreshold}
                  onChange={(e) => setNewPartThreshold(parseInt(e.target.value, 10) || 0)}
                  className={styles.formInput}
                />
              </div>
            </div>
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>Specs / Notes</label>
              <input
                type="text"
                value={newPartSpecs}
                onChange={(e) => setNewPartSpecs(e.target.value)}
                className={styles.formInput}
                placeholder="Voltage, pinout, or vendor"
              />
            </div>
            <button type="submit" disabled={isAddingPart} className={styles.submitBtn}>
              {isAddingPart ? "Saving..." : "Save Component"}
            </button>
          </form>
        </div>
      )}

      <div className={styles.filterCard}>
        <input
          type="text"
          placeholder="Search components..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className={styles.searchInput}
        />
        <div className={styles.categoryScroll}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`${styles.categoryPill} ${selectedCategory === cat ? styles.categoryPillActive : ""}`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {filteredInventory.length === 0 ? (
        <div className={styles.emptyState}>No components match your filter.</div>
      ) : viewMode === "ledger" ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Component</th>
                <th>Category</th>
                <th style={{ textAlign: "center" }}>On Shelf</th>
                <th style={{ textAlign: "center" }}>In Projects / Borrowed</th>
                <th style={{ textAlign: "center" }}>Total Owned</th>
                <th style={{ textAlign: "right" }}>Unit Price</th>
                {canEditStore && <th style={{ textAlign: "center" }}>Min Alert</th>}
                {canEditStore && <th style={{ textAlign: "right" }}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filteredInventory.map((item) => {
                const isLow = isLowStockItem(item);
                const usage = allocatedByItem.get(item.id);
                const deployedTotal = (usage?.inProjects || 0) + (usage?.borrowed || 0);
                const totalOwned = item.quantity + deployedTotal;

                return (
                  <tr key={item.id} style={isLow ? { background: "#fef2f2" } : undefined}>
                    <td style={{ maxWidth: 320 }}>
                      <div style={{ fontWeight: 700, color: "#27211d" }}>{item.name}</div>
                      {item.specs && (
                        <div style={{ fontSize: "0.73rem", color: "#6f665e", marginTop: 2 }}>{item.specs}</div>
                      )}
                    </td>
                    <td>
                      <span
                        style={{
                          padding: "0.18rem 0.5rem",
                          borderRadius: 6,
                          background: "#fef3c7",
                          color: "#92400e",
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.category}
                      </span>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <span style={{ fontWeight: 800, fontSize: "0.95rem", color: isLow ? "#b91c1c" : item.quantity > 0 ? "#065f46" : "#6f665e" }}>
                        {item.quantity}
                      </span>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      {deployedTotal > 0 ? (
                        <button type="button" className={styles.badgeLink} onClick={() => setBreakdownItem(item)}>
                          {deployedTotal} active
                        </button>
                      ) : (
                        <span style={{ color: "#a89f96", fontSize: "0.78rem" }}>0</span>
                      )}
                    </td>
                    <td style={{ textAlign: "center", fontWeight: 700 }}>{totalOwned}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      {item.price ? `৳${item.price.toLocaleString()}` : "—"}
                    </td>
                    {canEditStore && (
                      <td style={{ textAlign: "center" }}>
                        <input
                          type="number"
                          min={0}
                          aria-label={`Min alert for ${item.name}`}
                          defaultValue={item.minThreshold}
                          onBlur={(e) => {
                            const next = parseInt(e.target.value, 10) || 0;
                            if (next !== item.minThreshold) handleUpdateMinAlert(item.id, next);
                          }}
                          style={{
                            width: 48,
                            padding: "0.2rem 0.35rem",
                            textAlign: "center",
                            border: "1px solid #dfd7cc",
                            borderRadius: 6,
                            fontSize: "0.78rem",
                            background: "#faf8f4",
                          }}
                        />
                      </td>
                    )}
                    {canEditStore && (
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                          <button type="button" onClick={() => handleUpdateQuantity(item.id, -1, item.quantity)} className={styles.stepperBtn} aria-label="Decrease shelf stock">
                            <Minus size={13} />
                          </button>
                          <button type="button" onClick={() => handleUpdateQuantity(item.id, 1, item.quantity)} className={styles.stepperBtn} aria-label="Increase shelf stock">
                            <Plus size={13} />
                          </button>
                          <button type="button" onClick={() => handleDeletePart(item)} className={styles.deleteBtn}>
                            Delete
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.inventoryGrid}>
          {filteredInventory.map((item) => {
            const isLow = isLowStockItem(item);
            const usage = allocatedByItem.get(item.id);
            const deployedTotal = (usage?.inProjects || 0) + (usage?.borrowed || 0);

            return (
              <div key={item.id} className={styles.partCard} style={{ borderLeftColor: isLow ? "#b91c1c" : "#9c6f18" }}>
                <div>
                  <div className={styles.partCategory}>{item.category}</div>
                  <h3 className={styles.partName}>{item.name}</h3>
                  {item.specs && <div style={{ fontSize: "0.74rem", color: "#6f665e", marginBottom: 6 }}>{item.specs}</div>}
                  <div style={{ display: "flex", alignItems: "baseline", gap: "0.6rem", flexWrap: "wrap" }}>
                    <span className={styles.partQuantity} style={{ color: isLow ? "#b91c1c" : "#065f46" }}>
                      {item.quantity} <span className={styles.quantitySub}>on shelf</span>
                    </span>
                    {deployedTotal > 0 && (
                      <button type="button" className={styles.badgeLink} onClick={() => setBreakdownItem(item)}>
                        {deployedTotal} in projects
                      </button>
                    )}
                  </div>
                  <div className={styles.partPrice} style={{ marginTop: 4 }}>
                    {item.price ? `৳${item.price.toLocaleString()} / unit` : "No unit price"}
                  </div>
                </div>
                {canEditStore && (
                  <div className={styles.controlArea}>
                    <div className={styles.stepperGroup}>
                      <button type="button" onClick={() => handleUpdateQuantity(item.id, -1, item.quantity)} className={styles.stepperBtn}>
                        <Minus size={14} />
                      </button>
                      <button type="button" onClick={() => handleUpdateQuantity(item.id, 1, item.quantity)} className={styles.stepperBtn}>
                        <Plus size={14} />
                      </button>
                    </div>
                    <button type="button" onClick={() => handleDeletePart(item)} className={styles.deleteBtn}>
                      Delete
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Breakdown Modal: Where is this part? */}
      {breakdownItem && (
        <div className={styles.modalOverlay} onClick={() => setBreakdownItem(null)}>
          <div className={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.85rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#27211d" }}>{breakdownItem.name}</h3>
                <div style={{ fontSize: "0.78rem", color: "#6f665e" }}>
                  On Shelf: <strong>{breakdownItem.quantity}</strong> · Active Allocations: <strong>{(activeBreakdown?.inProjects || 0) + (activeBreakdown?.borrowed || 0)}</strong>
                </div>
              </div>
              <button type="button" onClick={() => setBreakdownItem(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#6f665e" }}>
                <X size={18} />
              </button>
            </div>

            {(activeBreakdown?.allocList || []).length > 0 && (
              <div style={{ marginBottom: "1rem" }}>
                <div style={{ fontSize: "0.74rem", fontWeight: 800, color: "#84243a", textTransform: "uppercase", marginBottom: "0.4rem" }}>
                  Allocated to Projects / BOMs
                </div>
                {activeBreakdown!.allocList.map((a) => (
                  <div key={a.id} style={{ padding: "0.6rem 0.75rem", borderRadius: 8, background: "#faf8f4", border: "1px solid #efe9df", marginBottom: "0.4rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>{a.project_title}</div>
                      <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>
                        {a.competition_name || "Lab Project"}{a.segment_name ? ` · ${a.segment_name}` : ""}
                      </div>
                    </div>
                    <strong style={{ color: "#1d4ed8", fontSize: "0.86rem" }}>
                      {a.quantity_allocated - a.quantity_returned} pcs
                    </strong>
                  </div>
                ))}
              </div>
            )}

            {(activeBreakdown?.checkoutList || []).length > 0 && (
              <div>
                <div style={{ fontSize: "0.74rem", fontWeight: 800, color: "#9c6f18", textTransform: "uppercase", marginBottom: "0.4rem" }}>
                  Checked Out by Members
                </div>
                {activeBreakdown!.checkoutList.map((c) => (
                  <div key={c.id} style={{ padding: "0.6rem 0.75rem", borderRadius: 8, background: "#faf8f4", border: "1px solid #efe9df", marginBottom: "0.4rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>{c.userName}</div>
                      <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>
                        {c.expectedReturnDate ? `Due ${c.expectedReturnDate}` : "Active loan"}{c.competitionName ? ` · ${c.competitionName}` : ""}
                      </div>
                    </div>
                    <strong style={{ color: "#9c6f18", fontSize: "0.86rem" }}>{c.quantity} pcs</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Part Request Modal */}
      {showRequestModal && (
        <div className={styles.modalOverlay} onClick={() => setShowRequestModal(false)}>
          <div className={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", color: "#27211d" }}>Request Part</h3>
              <button type="button" onClick={() => setShowRequestModal(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#6f665e" }}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleQuickRequest} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div>
                <label className={styles.formLabel}>Component Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Component name"
                  value={reqPartName}
                  onChange={(e) => setReqPartName(e.target.value)}
                  className={styles.formInput}
                />
              </div>
              <div>
                <label className={styles.formLabel}>Project / Reason</label>
                <textarea
                  placeholder="Where will this be used?"
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                  className={styles.formInput}
                  rows={3}
                />
              </div>
              <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setShowRequestModal(false)} className={styles.backBtn}>Cancel</button>
                <button type="submit" disabled={isSubmittingReq} className={styles.submitBtn}>
                  {isSubmittingReq ? "Sending..." : "Submit Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
