"use client";

import { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt } from "@/lib/treasuryTypes";
import {
  normalizeInventoryCategory,
  normalizeInventoryItem,
  RelationalInventoryItem,
  STANDARD_INVENTORY_CATEGORIES,
} from "@/lib/portalRelations";
import {
  BD_MARKET_REFERENCE_PARTS,
  BOM_ITEM_STATUS_LABELS,
  BOM_STATUS_LABELS,
  type BomFundingSource,
  type BomsPayload,
  type CompetitionPoolSummaryLite,
  type InventoryAllocation,
  type ProjectBom,
  type ProjectBomItem,
} from "@/lib/bomTypes";
import { generateProcurementPDF } from "@/lib/procurementPdf";
import { ReceiptLightbox } from "@/components/treasury/ReceiptLightbox";
import styles from "./bom.module.css";
import {
  Layers,
  Plus,
  Minus,
  Trash2,
  FileDown,
  ShoppingBag,
  Package,
  Calendar,
  CheckCircle2,
  RotateCcw,
  Receipt,
  Search,
  Trophy,
  Wrench,
  X,
  Send,
  Upload,
} from "lucide-react";

function BomStudioContent() {
  const { user, role, canManage } = useAuth();
  const searchParams = useSearchParams();
  const canManageStore = role === "admin" || canManage("manage_store") || canManage("manage_finance");

  const initialCompFilter = searchParams.get("competitionId") || "";
  const initialTab = searchParams.get("tab") === "queue" ? "queue" : "boms";

  const [tab, setTab] = useState<"boms" | "queue">(initialTab);
  const [boms, setBoms] = useState<ProjectBom[]>([]);
  const [allocations, setAllocations] = useState<InventoryAllocation[]>([]);
  const [competitionPools, setCompetitionPools] = useState<Record<string, CompetitionPoolSummaryLite>>({});
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [inventory, setInventory] = useState<RelationalInventoryItem[]>([]);
  const [competitions, setCompetitions] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);

  const [sourceFilter, setSourceFilter] = useState<"all" | "competition" | "lab">(
    initialCompFilter ? "competition" : "all"
  );
  const [compIdFilter, setCompIdFilter] = useState(initialCompFilter);
  const [selectedBomId, setSelectedBomId] = useState<string>("");

  const [adderTab, setAdderTab] = useState<"shelf" | "market">("shelf");
  const [shelfSearch, setShelfSearch] = useState("");
  const [shelfCategory, setShelfCategory] = useState("All");
  const [shelfQtyById, setShelfQtyById] = useState<Record<string, number>>({});

  // Market item form
  const [mktName, setMktName] = useState("");
  const [mktCategory, setMktCategory] = useState<string>(STANDARD_INVENTORY_CATEGORIES[1]);
  const [mktVendor, setMktVendor] = useState("");
  const [mktQty, setMktQty] = useState(1);
  const [mktEstPrice, setMktEstPrice] = useState("");
  const [mktNotes, setMktNotes] = useState("");

  // New BOM Modal (supports deep-link ?new=1&taskId=...&taskTitle=...&competitionId=...)
  const qNew = searchParams.get("new") === "1";
  const qTaskId = searchParams.get("taskId") || "";
  const qTaskTitle = searchParams.get("taskTitle") || "";
  const [newBomOpen, setNewBomOpen] = useState(qNew);
  const [nbTitle, setNbTitle] = useState(qTaskTitle ? `${qTaskTitle} BOM` : "");
  const [nbFunding, setNbFunding] = useState<BomFundingSource>(initialCompFilter ? "competition" : "lab");
  const [nbCompId, setNbCompId] = useState(initialCompFilter);
  const [nbSegmentId, setNbSegmentId] = useState("");
  const [nbTaskId, setNbTaskId] = useState(qTaskId);
  const [nbNotes, setNbNotes] = useState("");
  const [creatingBom, setCreatingBom] = useState(false);

  // Approve & Arrival Date Modal
  const [approveBom, setApproveBom] = useState<ProjectBom | null>(null);
  const [arrivalDate, setArrivalDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().split("T")[0];
  });

  // Record Purchase & Receipt Modal
  const [purchaseBom, setPurchaseBom] = useState<ProjectBom | null>(null);
  const [purchaseLines, setPurchaseLines] = useState<
    Array<{
      itemId: string;
      partName: string;
      included: boolean;
      qtyPurchased: number;
      extraShelfQty: number;
      actualUnitPriceBdt: number;
    }>
  >([]);
  const [purchaseVendor, setPurchaseVendor] = useState("");
  const [purchaseMethod, setPurchaseMethod] = useState("Cash");
  const [purchaseTxnRef, setPurchaseTxnRef] = useState("");
  const [purchaseReceiptUrl, setPurchaseReceiptUrl] = useState<string | null>(null);
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [purchaseError, setPurchaseError] = useState("");

  // Return Parts to Shelf Modal (Harvest)
  const [harvestBom, setHarvestBom] = useState<ProjectBom | null>(null);
  const [harvestRows, setHarvestRows] = useState<
    Array<{ allocationId: string; partName: string; remaining: number; returnQty: number; markConsumed: boolean }>
  >([]);
  const [markBomDone, setMarkBomDone] = useState(true);
  const [savingHarvest, setSavingHarvest] = useState(false);

  // Receipt preview
  const [receiptView, setReceiptView] = useState<{ url: string; title?: string } | null>(null);

  const [busyAction, setBusyAction] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const flash = (text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast(null), 4000);
  };

  const loadBoms = useCallback(async () => {
    if (!user) return;
    try {
      const res = await treasuryFetch<BomsPayload>("/api/boms");
      setBoms(res.boms || []);
      setAllocations(res.allocations || []);
      setCompetitionPools(res.competitionPools || {});
      setPendingQueueCount(res.pendingQueueCount || 0);
      setSelectedBomId((prev) => {
        if (prev && res.boms.some((b) => b.id === prev)) return prev;
        if (initialCompFilter) {
          const match = res.boms.find((b) => b.competition_id === initialCompFilter);
          if (match) return match.id;
        }
        return res.boms[0]?.id || "";
      });
    } catch (err: any) {
      flash(err?.message || "Failed to load BOMs.", true);
    } finally {
      setLoading(false);
    }
  }, [user, initialCompFilter]);

  useEffect(() => {
    loadBoms();
  }, [loadBoms]);

  useEffect(() => {
    const uInv = onSnapshot(collection(db, "inventory"), (snap) => {
      setInventory(
        snap.docs
          .map((d) => normalizeInventoryItem({ id: d.id, ...d.data() }))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
    });
    const uComp = onSnapshot(collection(db, "competitions"), (snap) => {
      setCompetitions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });
    if (user) {
      treasuryFetch<{ tasks: any[] }>("/api/tasks")
        .then((res) => setTasks(res.tasks || []))
        .catch(() => {});
    }
    return () => {
      uInv();
      uComp();
    };
  }, [user]);

  const filteredBoms = useMemo(() => {
    return boms.filter((b) => {
      if (sourceFilter !== "all" && b.funding_source !== sourceFilter) return false;
      if (compIdFilter && b.competition_id !== compIdFilter) return false;
      return true;
    });
  }, [boms, sourceFilter, compIdFilter]);

  const queueBoms = useMemo(
    () => boms.filter((b) => b.status === "requested" || b.status === "approved"),
    [boms]
  );

  const activeBom = useMemo(
    () => boms.find((b) => b.id === selectedBomId) || filteredBoms[0] || null,
    [boms, selectedBomId, filteredBoms]
  );

  const activePool = activeBom?.competition_id ? competitionPools[activeBom.competition_id] : null;
  const activeBomAllocs = useMemo(
    () =>
      activeBom
        ? allocations.filter((a) => a.bom_id === activeBom.id && a.status === "in_project")
        : [],
    [allocations, activeBom]
  );

  const filteredShelf = useMemo(() => {
    const q = shelfSearch.toLowerCase().trim();
    return inventory.filter((item) => {
      const cat = normalizeInventoryCategory(item.category);
      if (shelfCategory !== "All" && cat !== shelfCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        (item.specs || "").toLowerCase().includes(q)
      );
    });
  }, [inventory, shelfSearch, shelfCategory]);

  const selectedCompObj = competitions.find((c) => c.id === nbCompId);
  const selectedCompSegments: any[] = Array.isArray(selectedCompObj?.segments) ? selectedCompObj.segments : [];

  const handleCreateBom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbTitle.trim()) return;
    if (nbFunding === "competition" && !nbCompId) {
      flash("Select a competition.", true);
      return;
    }
    const comp = competitions.find((c) => c.id === nbCompId);
    const seg = selectedCompSegments.find((s) => s.id === nbSegmentId);
    const task = tasks.find((t) => t.id === nbTaskId);

    setCreatingBom(true);
    try {
      const res = await treasuryFetch<{ bom: ProjectBom }>("/api/boms", {
        method: "POST",
        body: JSON.stringify({
          title: nbTitle.trim(),
          fundingSource: nbFunding,
          competitionId: nbFunding === "competition" ? comp?.id : null,
          competitionName: nbFunding === "competition" ? comp?.name : null,
          segmentId: seg?.id || null,
          segmentName: seg?.name || null,
          taskId: task?.id || null,
          taskTitle: task?.title || null,
          notes: nbNotes.trim() || null,
        }),
      });
      setNewBomOpen(false);
      setNbTitle("");
      setNbNotes("");
      setNbSegmentId("");
      setNbTaskId("");
      await loadBoms();
      setSelectedBomId(res.bom.id);
      setTab("boms");
      flash(`Created "${res.bom.title}".`);
    } catch (err: any) {
      flash(err?.message || "Failed to create BOM.", true);
    } finally {
      setCreatingBom(false);
    }
  };

  const handleDeleteBom = async (bom: ProjectBom) => {
    if (!window.confirm(`Delete "${bom.title}"? Shelf-pulled items will be restored to Lab Inventory.`)) return;
    setBusyAction(true);
    try {
      await treasuryFetch(`/api/boms/${bom.id}`, { method: "DELETE" });
      flash(`Deleted "${bom.title}".`);
      setSelectedBomId("");
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Delete failed.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddFromShelf = async (inv: RelationalInventoryItem) => {
    if (!activeBom) return;
    const qty = Math.max(1, shelfQtyById[inv.id] || 1);
    setBusyAction(true);
    try {
      await treasuryFetch(`/api/boms/${activeBom.id}`, {
        method: "POST",
        body: JSON.stringify({ action: "add_from_inventory", inventoryItemId: inv.id, quantity: qty }),
      });
      flash(`Allocated ${qty}x ${inv.name} from lab shelf.`);
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Could not allocate part.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleAdjustShelf = async (invId: string, delta: number) => {
    if (!activeBom || !canManageStore) return;
    try {
      await treasuryFetch(`/api/boms/${activeBom.id}`, {
        method: "POST",
        body: JSON.stringify({ action: "adjust_shelf_stock", inventoryItemId: invId, delta }),
      });
    } catch (err: any) {
      flash(err?.message || "Stock update failed.", true);
    }
  };

  const handleAddMarketItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBom || !mktName.trim()) return;
    setBusyAction(true);
    try {
      await treasuryFetch(`/api/boms/${activeBom.id}`, {
        method: "POST",
        body: JSON.stringify({
          action: "add_market_item",
          partName: mktName.trim(),
          category: mktCategory,
          vendor: mktVendor.trim() || null,
          quantity: Math.max(1, mktQty),
          estUnitPriceBdt: Math.max(0, Number(mktEstPrice) || 0),
          notes: mktNotes.trim() || null,
        }),
      });
      setMktName("");
      setMktVendor("");
      setMktQty(1);
      setMktEstPrice("");
      setMktNotes("");
      flash("Added market item.");
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Failed to add item.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoveItem = async (item: ProjectBomItem) => {
    if (!activeBom) return;
    const msg =
      item.source_type === "inventory" && item.status === "from_shelf"
        ? `Remove "${item.part_name}" and return ${item.quantity} pc(s) to shelf?`
        : `Remove "${item.part_name}" from this BOM?`;
    if (!window.confirm(msg)) return;
    try {
      await treasuryFetch(`/api/boms/${activeBom.id}`, {
        method: "POST",
        body: JSON.stringify({ action: "remove_item", itemId: item.id }),
      });
      flash(`Removed ${item.part_name}.`);
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Failed to remove item.", true);
    }
  };

  const handleRequestApproval = async (bom: ProjectBom) => {
    setBusyAction(true);
    try {
      await treasuryFetch(`/api/boms/${bom.id}`, {
        method: "POST",
        body: JSON.stringify({ action: "request_procurement" }),
      });
      flash("Submitted to Procurement Queue.");
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Could not submit request.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveBom) return;
    setBusyAction(true);
    try {
      await treasuryFetch(`/api/boms/${approveBom.id}`, {
        method: "POST",
        body: JSON.stringify({ action: "approve_procurement", expectedArrivalDate: arrivalDate || null }),
      });
      flash(`Approved "${approveBom.title}".`);
      setApproveBom(null);
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Approval failed.", true);
    } finally {
      setBusyAction(false);
    }
  };

  const openPurchaseModal = (bom: ProjectBom) => {
    const buyable = bom.items.filter((i) =>
      ["to_buy", "requested", "approved"].includes(i.status)
    );
    if (buyable.length === 0) {
      flash("No pending market items to record.", true);
      return;
    }
    setPurchaseLines(
      buyable.map((i) => ({
        itemId: i.id,
        partName: i.part_name,
        included: true,
        qtyPurchased: i.quantity,
        extraShelfQty: 0,
        actualUnitPriceBdt: i.est_unit_price_bdt || 0,
      }))
    );
    setPurchaseVendor(buyable[0]?.vendor || "");
    setPurchaseMethod("Cash");
    setPurchaseTxnRef("");
    setPurchaseReceiptUrl(null);
    setPurchaseError("");
    setPurchaseBom(bom);
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseBom) return;
    const selected = purchaseLines.filter((l) => l.included);
    if (selected.length === 0) {
      setPurchaseError("Select at least one purchased item.");
      return;
    }
    setPurchaseError("");
    setSavingPurchase(true);
    try {
      const res = await treasuryFetch<{ grandTotal: number; fundingSource: string }>(
        `/api/boms/${purchaseBom.id}`,
        {
          method: "POST",
          body: JSON.stringify({
            action: "record_purchase",
            vendor: purchaseVendor.trim() || null,
            paidVia: purchaseMethod,
            txnRef: purchaseTxnRef.trim() || null,
            receiptDataUrl: purchaseReceiptUrl,
            items: selected.map((l) => ({
              itemId: l.itemId,
              qtyPurchased: l.qtyPurchased,
              extraShelfQty: l.extraShelfQty,
              actualUnitPriceBdt: l.actualUnitPriceBdt,
            })),
          }),
        }
      );
      flash(
        `Recorded ${formatBdt(res.grandTotal)} to ${
          res.fundingSource === "competition" ? "Competition Pool" : "Main Lab Ledger"
        }.`
      );
      setPurchaseBom(null);
      setPurchaseError("");
      await loadBoms();
    } catch (err: any) {
      const msg = err?.message || "Failed to record purchase.";
      setPurchaseError(msg);
      flash(msg, true);
    } finally {
      setSavingPurchase(false);
    }
  };

  const openHarvestModal = (bom: ProjectBom) => {
    const active = allocations.filter((a) => a.bom_id === bom.id && a.status === "in_project");
    if (active.length === 0) {
      flash("No active parts allocated to this BOM.", true);
      return;
    }
    setHarvestRows(
      active.map((a) => {
        const remaining = Math.max(0, a.quantity_allocated - a.quantity_returned);
        return {
          allocationId: a.id,
          partName: a.part_name,
          remaining,
          returnQty: remaining,
          markConsumed: false,
        };
      })
    );
    setMarkBomDone(true);
    setHarvestBom(bom);
  };

  const handleConfirmHarvest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!harvestBom) return;
    setSavingHarvest(true);
    try {
      await treasuryFetch(`/api/boms/${harvestBom.id}`, {
        method: "POST",
        body: JSON.stringify({
          action: "harvest_parts",
          markBomCompleted: markBomDone,
          decisions: harvestRows.map((r) => ({
            allocationId: r.allocationId,
            returnQty: r.markConsumed ? 0 : r.returnQty,
            markConsumed: r.markConsumed,
          })),
        }),
      });
      flash("Parts updated on Lab Shelf.");
      setHarvestBom(null);
      await loadBoms();
    } catch (err: any) {
      flash(err?.message || "Failed to return parts.", true);
    } finally {
      setSavingHarvest(false);
    }
  };

  const handleExportPdf = async (bom: ProjectBom) => {
    const marketItems = bom.items.filter((i) =>
      ["to_buy", "requested", "approved"].includes(i.status)
    );
    if (marketItems.length === 0) {
      flash("No 'To Buy' items to print.", true);
      return;
    }
    await generateProcurementPDF({
      projectName: bom.competition_name ? `${bom.title} (${bom.competition_name})` : bom.title,
      requestedBy: bom.created_by_name || user?.email || "RoboBee Team",
      items: marketItems.map((i) => ({
        name: i.part_name,
        quantity: i.quantity,
        category: i.category,
        notes: i.notes || undefined,
      })),
    });
  };

  const purchasePreviewTotal = purchaseLines
    .filter((l) => l.included)
    .reduce(
      (s, l) =>
        s +
        (Number(l.qtyPurchased || 0) + Number(l.extraShelfQty || 0)) *
          Number(l.actualUnitPriceBdt || 0),
      0
    );

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <Layers size={25} color="#84243a" />
            <h1 className={styles.title}>Project BOM &amp; Procurement</h1>
          </div>
          <p className={styles.subtitle}>
            Build parts lists from lab stock or market, link competition pools, and track receipts.
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link href="/dashboard/inventory" className={styles.secondaryBtn}>
            <Package size={14} /> Lab Inventory
          </Link>
          <button type="button" className={styles.primaryBtn} onClick={() => setNewBomOpen(true)}>
            <Plus size={15} /> New BOM
          </button>
        </div>
      </div>

      {toast && (
        <div className={`${styles.toast} ${toast.error ? styles.toastError : ""}`}>{toast.text}</div>
      )}

      <div className={styles.tabBar}>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === "boms" ? styles.tabBtnActive : ""}`}
          onClick={() => setTab("boms")}
        >
          <Layers size={14} /> BOMs ({boms.length})
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === "queue" ? styles.tabBtnActive : ""}`}
          onClick={() => setTab("queue")}
        >
          <ShoppingBag size={14} /> Procurement Queue
          {pendingQueueCount > 0 && <span className={styles.tabCount}>{pendingQueueCount}</span>}
        </button>
      </div>

      {loading ? (
        <div className={styles.card}>
          <div className={styles.emptyState}>Loading BOMs...</div>
        </div>
      ) : tab === "queue" ? (
        <div className={styles.card}>
          {queueBoms.length === 0 ? (
            <div className={styles.emptyState}>No BOMs currently awaiting approval or purchase.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              {queueBoms.map((b) => {
                const pool = b.competition_id ? competitionPools[b.competition_id] : null;
                return (
                  <div
                    key={b.id}
                    style={{
                      border: "1px solid #dfd7cc",
                      borderRadius: 12,
                      padding: "1rem",
                      background: "#faf8f4",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "1rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "0.98rem", color: "#27211d" }}>{b.title}</strong>
                        <span className={`${styles.badge} ${b.status === "approved" ? styles.badgeGreen : styles.badgeGold}`}>
                          {BOM_STATUS_LABELS[b.status]}
                        </span>
                        <span className={`${styles.badge} ${b.funding_source === "competition" ? styles.badgeMaroon : styles.badgeBlue}`}>
                          {b.funding_source === "competition" ? b.competition_name || "Competition Pool" : "Main Lab Fund"}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#6f665e", marginTop: 4 }}>
                        {b.to_buy_count || 0} item(s) to buy · Est.{" "}
                        <strong>{formatBdt(b.est_to_buy_bdt || 0)}</strong>
                        {b.expected_arrival_date ? ` · ETA: ${b.expected_arrival_date}` : ""}
                        {pool ? ` · Pool Balance: ${formatBdt(pool.netBalanceBdt)}` : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                      <button type="button" className={styles.secondaryBtn} onClick={() => handleExportPdf(b)}>
                        <FileDown size={13} /> PDF
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => {
                          setSelectedBomId(b.id);
                          setTab("boms");
                        }}
                      >
                        Open
                      </button>
                      {canManageStore && b.status === "requested" && (
                        <button type="button" className={styles.goldBtn} onClick={() => setApproveBom(b)}>
                          <Calendar size={13} /> Approve &amp; ETA
                        </button>
                      )}
                      {canManageStore && (
                        <button type="button" className={styles.primaryBtn} onClick={() => openPurchaseModal(b)}>
                          <Receipt size={13} /> Record Purchase
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className={styles.workspace}>
          {/* Left: BOM List */}
          <aside className={styles.sidebarCard}>
            <div className={styles.filterRow}>
              {(["all", "competition", "lab"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`${styles.filterPill} ${sourceFilter === f ? styles.filterPillActive : ""}`}
                  onClick={() => {
                    setSourceFilter(f);
                    if (f !== "competition") setCompIdFilter("");
                  }}
                >
                  {f === "all" ? "All" : f === "competition" ? "Competitions" : "Lab"}
                </button>
              ))}
            </div>

            {sourceFilter === "competition" && (
              <select
                className={styles.select}
                value={compIdFilter}
                onChange={(e) => setCompIdFilter(e.target.value)}
                aria-label="Filter by competition"
              >
                <option value="">All Competitions</option>
                {competitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <div className={styles.bomList}>
              {filteredBoms.length === 0 ? (
                <div className={styles.emptyState}>No BOMs found.</div>
              ) : (
                filteredBoms.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`${styles.bomListItem} ${activeBom?.id === b.id ? styles.bomListItemActive : ""}`}
                    onClick={() => setSelectedBomId(b.id)}
                  >
                    <span className={styles.bomItemTitle}>{b.title}</span>
                    <span className={styles.bomItemMeta}>
                      <span className={`${styles.badge} ${b.funding_source === "competition" ? styles.badgeMaroon : styles.badgeBlue}`}>
                        {b.funding_source === "competition" ? (
                          <>
                            <Trophy size={10} /> Event
                          </>
                        ) : (
                          <>
                            <Wrench size={10} /> Lab
                          </>
                        )}
                      </span>
                      <span>{BOM_STATUS_LABELS[b.status]}</span>
                    </span>
                    <span style={{ fontSize: "0.73rem", color: "#6f665e" }}>
                      {b.competition_name || b.task_title || "General Project"} · {b.items.length} parts
                    </span>
                  </button>
                ))
              )}
            </div>
          </aside>

          {/* Right: Active BOM */}
          <div className={styles.mainPanel}>
            {!activeBom ? (
              <div className={styles.card}>
                <div className={styles.emptyState}>Select a BOM or create a new one.</div>
              </div>
            ) : (
              <>
                <div className={styles.card} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem", flexWrap: "wrap" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <h2 style={{ margin: 0, fontSize: "1.2rem", color: "#27211d" }}>{activeBom.title}</h2>
                        <span className={`${styles.badge} ${activeBom.status === "procured" || activeBom.status === "completed" ? styles.badgeGreen : activeBom.status === "requested" ? styles.badgeGold : styles.badgeGray}`}>
                          {BOM_STATUS_LABELS[activeBom.status]}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "#6f665e", marginTop: 3 }}>
                        {activeBom.funding_source === "competition"
                          ? `Competition: ${activeBom.competition_name || ""}${activeBom.segment_name ? ` · ${activeBom.segment_name}` : ""}`
                          : activeBom.task_title
                          ? `Lab Task: ${activeBom.task_title}`
                          : "Funded by Main Lab Treasury"}
                        {activeBom.expected_arrival_date ? ` · ETA: ${activeBom.expected_arrival_date}` : ""}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      <button type="button" className={styles.secondaryBtn} onClick={() => handleExportPdf(activeBom)}>
                        <FileDown size={13} /> Shopping List PDF
                      </button>
                      <Link
                        href={`/dashboard/finance?tab=claims&bomId=${activeBom.id}&bomTitle=${encodeURIComponent(activeBom.title)}${activeBom.competition_id ? `&competitionId=${activeBom.competition_id}` : ""}`}
                        className={styles.secondaryBtn}
                      >
                        <Receipt size={13} /> Claim Urgent Buy
                      </Link>
                      {activeBomAllocs.length > 0 && canManageStore && (
                        <button type="button" className={styles.secondaryBtn} onClick={() => openHarvestModal(activeBom)}>
                          <RotateCcw size={13} /> Return Parts to Shelf
                        </button>
                      )}
                      {canManageStore && (
                        <button type="button" className={styles.dangerBtn} onClick={() => handleDeleteBom(activeBom)}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Funding Pool / Cost Strip */}
                  <div className={styles.poolBar}>
                    <div className={styles.poolMetrics}>
                      <div className={styles.metric}>
                        <span className={styles.metricLabel}>Funding Source</span>
                        <span className={styles.metricValue} style={{ fontSize: "0.88rem", color: activeBom.funding_source === "competition" ? "#84243a" : "#1d4ed8" }}>
                          {activeBom.funding_source === "competition" ? "Competition Pool" : "Main Lab Fund"}
                        </span>
                      </div>
                      {activePool && (
                        <div className={styles.metric}>
                          <span className={styles.metricLabel}>Pool Balance</span>
                          <span className={styles.metricValue} style={{ color: activePool.netBalanceBdt >= 0 ? "#065f46" : "#b91c1c" }}>
                            {formatBdt(activePool.netBalanceBdt)}
                          </span>
                        </div>
                      )}
                      <div className={styles.metric}>
                        <span className={styles.metricLabel}>Est. To Buy</span>
                        <span className={styles.metricValue}>{formatBdt(activeBom.est_to_buy_bdt || 0)}</span>
                      </div>
                      <div className={styles.metric}>
                        <span className={styles.metricLabel}>Actual Spent</span>
                        <span className={styles.metricValue} style={{ color: "#84243a" }}>
                          {formatBdt(activeBom.actual_spent_bdt || 0)}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                      {activeBom.items.some((i) => i.status === "to_buy") && (
                        <button
                          type="button"
                          className={styles.goldBtn}
                          disabled={busyAction}
                          onClick={() => handleRequestApproval(activeBom)}
                        >
                          <Send size={13} /> Request Approval
                        </button>
                      )}
                      {canManageStore && activeBom.status === "requested" && (
                        <button type="button" className={styles.goldBtn} onClick={() => setApproveBom(activeBom)}>
                          <Calendar size={13} /> Set Arrival Date
                        </button>
                      )}
                      {canManageStore && activeBom.items.some((i) => ["to_buy", "requested", "approved"].includes(i.status)) && (
                        <button type="button" className={styles.primaryBtn} onClick={() => openPurchaseModal(activeBom)}>
                          <CheckCircle2 size={13} /> Record Purchase &amp; Receipt
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Items Table */}
                  {activeBom.items.length === 0 ? (
                    <div className={styles.emptyState}>No parts added yet. Pull from Lab Shelf or add market items below.</div>
                  ) : (
                    <div className={styles.tableWrap}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>Part</th>
                            <th>Source</th>
                            <th style={{ textAlign: "center" }}>Qty</th>
                            <th style={{ textAlign: "right" }}>Est. Unit</th>
                            <th style={{ textAlign: "right" }}>Actual Total</th>
                            <th>Status</th>
                            <th style={{ textAlign: "right" }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeBom.items.map((item) => {
                            const actualTotal =
                              item.actual_unit_price_bdt !== null &&
                              ["purchased", "returned_to_shelf", "consumed"].includes(item.status)
                                ? item.actual_unit_price_bdt * item.quantity
                                : null;
                            return (
                              <tr key={item.id}>
                                <td>
                                  <strong style={{ color: "#27211d" }}>{item.part_name}</strong>
                                  <div style={{ fontSize: "0.72rem", color: "#6f665e" }}>
                                    {item.category}
                                    {item.vendor ? ` · ${item.vendor}` : ""}
                                  </div>
                                </td>
                                <td>
                                  <span
                                    className={`${styles.badge} ${
                                      item.source_type === "inventory"
                                        ? styles.badgeGreen
                                        : item.source_type === "emergency_claim"
                                        ? styles.badgeGold
                                        : styles.badgeBlue
                                    }`}
                                  >
                                    {item.source_type === "inventory"
                                      ? "Lab Shelf"
                                      : item.source_type === "emergency_claim"
                                      ? "Urgent Claim"
                                      : "Market"}
                                  </span>
                                </td>
                                <td style={{ textAlign: "center", fontWeight: 700 }}>{item.quantity}</td>
                                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                                  {item.source_type === "inventory" ? "—" : formatBdt(item.est_unit_price_bdt)}
                                </td>
                                <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
                                  {actualTotal !== null ? formatBdt(actualTotal) : "—"}
                                </td>
                                <td>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                    <span className={`${styles.badge} ${item.status === "purchased" || item.status === "returned_to_shelf" ? styles.badgeGreen : item.status === "requested" ? styles.badgeGold : styles.badgeGray}`}>
                                      {BOM_ITEM_STATUS_LABELS[item.status] || item.status}
                                    </span>
                                    {item.receipt_signed_url && (
                                      <button
                                        type="button"
                                        className={styles.secondaryBtn}
                                        style={{ padding: "0.14rem 0.45rem", minHeight: 24, fontSize: "0.7rem" }}
                                        onClick={() => setReceiptView({ url: item.receipt_signed_url!, title: item.part_name })}
                                      >
                                        Receipt
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td style={{ textAlign: "right" }}>
                                  {!["purchased", "returned_to_shelf", "consumed"].includes(item.status) && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItem(item)}
                                      style={{ background: "none", border: "none", color: "#b91c1c", cursor: "pointer" }}
                                      title="Remove item"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Add Parts Panel: Lab Shelf Search & Market Adder */}
                <div className={styles.card}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.85rem" }}>
                    <div className={styles.tabBar}>
                      <button
                        type="button"
                        className={`${styles.tabBtn} ${adderTab === "shelf" ? styles.tabBtnActive : ""}`}
                        onClick={() => setAdderTab("shelf")}
                      >
                        <Package size={14} /> From Lab Shelf
                      </button>
                      <button
                        type="button"
                        className={`${styles.tabBtn} ${adderTab === "market" ? styles.tabBtnActive : ""}`}
                        onClick={() => setAdderTab("market")}
                      >
                        <ShoppingBag size={14} /> Buy from Market
                      </button>
                    </div>
                  </div>

                  {adderTab === "shelf" ? (
                    <div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 190px", gap: "0.6rem" }}>
                        <div style={{ position: "relative" }}>
                          <Search size={15} color="#8a7f74" style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }} />
                          <input
                            type="text"
                            className={styles.input}
                            style={{ paddingLeft: "2rem" }}
                            placeholder="Search lab inventory..."
                            value={shelfSearch}
                            onChange={(e) => setShelfSearch(e.target.value)}
                          />
                        </div>
                        <select
                          className={styles.select}
                          value={shelfCategory}
                          onChange={(e) => setShelfCategory(e.target.value)}
                        >
                          <option value="All">All Categories</option>
                          {STANDARD_INVENTORY_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className={styles.shelfList}>
                        {filteredShelf.length === 0 ? (
                          <div className={styles.emptyState}>No matching items on the lab shelf.</div>
                        ) : (
                          filteredShelf.map((inv) => {
                            const qtyVal = shelfQtyById[inv.id] || 1;
                            return (
                              <div key={inv.id} className={styles.shelfRow}>
                                <div style={{ minWidth: 180, flex: 1 }}>
                                  <div style={{ fontWeight: 700, fontSize: "0.86rem", color: "#27211d" }}>
                                    {inv.name}
                                  </div>
                                  <div style={{ fontSize: "0.73rem", color: "#6f665e" }}>
                                    {inv.category}
                                    {inv.price ? ` · ৳${inv.price}` : ""}
                                  </div>
                                </div>

                                <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                                  {canManageStore && (
                                    <button
                                      type="button"
                                      className={styles.stepperBtn}
                                      onClick={() => handleAdjustShelf(inv.id, -1)}
                                      title="Adjust shelf down"
                                    >
                                      <Minus size={12} />
                                    </button>
                                  )}
                                  <span
                                    className={`${styles.badge} ${inv.quantity > 0 ? styles.badgeGreen : styles.badgeGray}`}
                                    style={{ minWidth: 66, justifyContent: "center" }}
                                  >
                                    {inv.quantity} on shelf
                                  </span>
                                  {canManageStore && (
                                    <button
                                      type="button"
                                      className={styles.stepperBtn}
                                      onClick={() => handleAdjustShelf(inv.id, 1)}
                                      title="Adjust shelf up"
                                    >
                                      <Plus size={12} />
                                    </button>
                                  )}
                                </div>

                                <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                                  <input
                                    type="number"
                                    min={1}
                                    max={Math.max(1, inv.quantity)}
                                    value={qtyVal}
                                    onChange={(e) =>
                                      setShelfQtyById((p) => ({
                                        ...p,
                                        [inv.id]: Math.max(1, parseInt(e.target.value, 10) || 1),
                                      }))
                                    }
                                    className={styles.input}
                                    style={{ width: 58, textAlign: "center", padding: "0.34rem" }}
                                    disabled={inv.quantity <= 0}
                                  />
                                  <button
                                    type="button"
                                    className={styles.primaryBtn}
                                    style={{ minHeight: 34, padding: "0.35rem 0.7rem", fontSize: "0.76rem" }}
                                    disabled={inv.quantity <= 0 || busyAction}
                                    onClick={() => handleAddFromShelf(inv)}
                                  >
                                    Use
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleAddMarketItem}>
                      <div className={styles.presetChips}>
                        {BD_MARKET_REFERENCE_PARTS.map((p) => (
                          <button
                            key={p.name}
                            type="button"
                            className={styles.presetChip}
                            onClick={() => {
                              setMktName(p.name);
                              setMktCategory(p.category);
                              setMktEstPrice(String(p.estPriceBdt));
                              setMktVendor(p.vendor);
                            }}
                          >
                            {p.name} · ৳{p.estPriceBdt}
                          </button>
                        ))}
                      </div>
                      <div className={styles.adderGrid}>
                        <div style={{ gridColumn: "span 2" }}>
                          <label className={styles.label}>Part Name *</label>
                          <input
                            required
                            className={styles.input}
                            placeholder="Component name"
                            value={mktName}
                            onChange={(e) => setMktName(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className={styles.label}>Category</label>
                          <select className={styles.select} value={mktCategory} onChange={(e) => setMktCategory(e.target.value)}>
                            {STANDARD_INVENTORY_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className={styles.label}>Vendor</label>
                          <input
                            className={styles.input}
                            placeholder="Shop name"
                            value={mktVendor}
                            onChange={(e) => setMktVendor(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className={styles.label}>Qty</label>
                          <input
                            type="number"
                            min={1}
                            required
                            className={styles.input}
                            value={mktQty}
                            onChange={(e) => setMktQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          />
                        </div>
                        <div>
                          <label className={styles.label}>Est. Unit (BDT)</label>
                          <input
                            type="number"
                            min={0}
                            className={styles.input}
                            placeholder="0"
                            value={mktEstPrice}
                            onChange={(e) => setMktEstPrice(e.target.value)}
                          />
                        </div>
                        <button type="submit" className={styles.primaryBtn} disabled={busyAction}>
                          <Plus size={14} /> Add Item
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* New BOM Modal */}
      {newBomOpen && (
        <div className={styles.modalOverlay} onClick={() => setNewBomOpen(false)}>
          <form className={styles.modalBox} onClick={(e) => e.stopPropagation()} onSubmit={handleCreateBom}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1.1rem", color: "#27211d" }}>Create Project BOM</h3>
              <button type="button" onClick={() => setNewBomOpen(false)} style={{ background: "none", border: "none", cursor: "pointer" }}>
                <X size={18} />
              </button>
            </div>
            <div>
              <label className={styles.label}>BOM Title *</label>
              <input
                required
                className={styles.input}
                placeholder="Project or squad build name"
                value={nbTitle}
                onChange={(e) => setNbTitle(e.target.value)}
              />
            </div>
            <div>
              <label className={styles.label}>Funding Source</label>
              <select className={styles.select} value={nbFunding} onChange={(e) => setNbFunding(e.target.value as BomFundingSource)}>
                <option value="competition">Competition Pool (isolated event budget)</option>
                <option value="lab">Main Lab Fund</option>
              </select>
            </div>
            {nbFunding === "competition" ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.7rem" }}>
                <div>
                  <label className={styles.label}>Competition *</label>
                  <select
                    required
                    className={styles.select}
                    value={nbCompId}
                    onChange={(e) => {
                      setNbCompId(e.target.value);
                      setNbSegmentId("");
                    }}
                  >
                    <option value="">Select competition</option>
                    {competitions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Squad / Segment</label>
                  <select className={styles.select} value={nbSegmentId} onChange={(e) => setNbSegmentId(e.target.value)}>
                    <option value="">All / Shared</option>
                    {selectedCompSegments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <label className={styles.label}>Linked Task (Optional)</label>
                <select className={styles.select} value={nbTaskId} onChange={(e) => setNbTaskId(e.target.value)}>
                  <option value="">Unlinked</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className={styles.label}>Notes</label>
              <textarea className={styles.textarea} rows={2} value={nbNotes} onChange={(e) => setNbNotes(e.target.value)} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setNewBomOpen(false)}>
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn} disabled={creatingBom}>
                {creatingBom ? "Creating..." : "Create BOM"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Approve & Set ETA Modal */}
      {approveBom && (
        <div className={styles.modalOverlay} onClick={() => setApproveBom(null)}>
          <form className={styles.modalBox} style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmApprove}>
            <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Approve Procurement</h3>
            <div style={{ fontSize: "0.84rem", color: "#6f665e" }}>{approveBom.title}</div>
            <div>
              <label className={styles.label}>Expected Arrival Date</label>
              <input type="date" className={styles.input} value={arrivalDate} onChange={(e) => setArrivalDate(e.target.value)} required />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setApproveBom(null)}>
                Cancel
              </button>
              <button type="submit" className={styles.goldBtn} disabled={busyAction}>
                Confirm Approval
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Purchase & Receipt Modal */}
      {purchaseBom && (
        <div className={styles.modalOverlay} onClick={() => setPurchaseBom(null)}>
          <form className={styles.modalBox} style={{ maxWidth: 700 }} onClick={(e) => e.stopPropagation()} onSubmit={handleSavePurchase}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.1rem" }}>Record Purchase &amp; Receipt</h3>
                <div style={{ fontSize: "0.78rem", color: "#84243a", fontWeight: 700 }}>
                  Deducts from:{" "}
                  {purchaseBom.funding_source === "competition"
                    ? `Competition Pool (${purchaseBom.competition_name})`
                    : "Main Lab Ledger"}
                </div>
              </div>
              <button type="button" onClick={() => setPurchaseBom(null)} style={{ background: "none", border: "none", cursor: "pointer" }}>
                <X size={18} />
              </button>
            </div>

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Buy</th>
                    <th>Part</th>
                    <th style={{ width: 70 }}>Qty</th>
                    <th style={{ width: 75 }}>Extra Shelf</th>
                    <th style={{ width: 100 }}>Actual Unit ৳</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseLines.map((line, idx) => (
                    <tr key={line.itemId}>
                      <td>
                        <input
                          type="checkbox"
                          checked={line.included}
                          onChange={(e) =>
                            setPurchaseLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, included: e.target.checked } : l))
                            )
                          }
                        />
                      </td>
                      <td style={{ fontWeight: 700 }}>{line.partName}</td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          className={styles.input}
                          value={line.qtyPurchased}
                          onChange={(e) =>
                            setPurchaseLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, qtyPurchased: Math.max(1, parseInt(e.target.value, 10) || 1) } : l
                              )
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          className={styles.input}
                          title="Spare pieces going directly to lab shelf"
                          value={line.extraShelfQty}
                          onChange={(e) =>
                            setPurchaseLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, extraShelfQty: Math.max(0, parseInt(e.target.value, 10) || 0) } : l
                              )
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          className={styles.input}
                          value={line.actualUnitPriceBdt}
                          onChange={(e) =>
                            setPurchaseLines((prev) =>
                              prev.map((l, i) =>
                                i === idx ? { ...l, actualUnitPriceBdt: Math.max(0, Number(e.target.value) || 0) } : l
                              )
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.7rem" }}>
              <div>
                <label className={styles.label}>Vendor</label>
                <input className={styles.input} value={purchaseVendor} onChange={(e) => setPurchaseVendor(e.target.value)} />
              </div>
              <div>
                <label className={styles.label}>Paid Via</label>
                <select className={styles.select} value={purchaseMethod} onChange={(e) => setPurchaseMethod(e.target.value)}>
                  <option value="Cash">Cash</option>
                  <option value="bKash">bKash</option>
                  <option value="Bank">Bank</option>
                </select>
              </div>
              <div>
                <label className={styles.label}>Memo / Ref</label>
                <input className={styles.input} value={purchaseTxnRef} onChange={(e) => setPurchaseTxnRef(e.target.value)} />
              </div>
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.65rem 0.85rem",
                borderRadius: 10,
                border: "1px dashed #c8bca9",
                background: "#faf8f4",
                cursor: "pointer",
                fontSize: "0.82rem",
              }}
            >
              {purchaseReceiptUrl ? (
                <>
                  <CheckCircle2 size={15} color="#065f46" />
                  <span style={{ color: "#065f46", fontWeight: 700 }}>Receipt photo attached</span>
                </>
              ) : (
                <>
                  <Upload size={15} color="#6f665e" />
                  <span>Upload receipt photo</span>
                </>
              )}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                style={{ display: "none" }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    setPurchaseReceiptUrl(await compressReceiptFile(f));
                  } catch (err: any) {
                    flash(err?.message || "Invalid image", true);
                  }
                }}
              />
            </label>

            {purchaseError && (
              <div
                role="alert"
                style={{
                  padding: "0.65rem 0.85rem",
                  borderRadius: 8,
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#991b1b",
                  fontSize: "0.84rem",
                  fontWeight: 600,
                }}
              >
                {purchaseError}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "1rem", color: "#84243a" }}>
                Total: {formatBdt(purchasePreviewTotal)}
              </strong>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button type="button" className={styles.secondaryBtn} onClick={() => setPurchaseBom(null)}>
                  Cancel
                </button>
                <button type="submit" className={styles.primaryBtn} disabled={savingPurchase}>
                  {savingPurchase ? "Saving..." : "Post Purchase"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Post-Event Return Parts Modal */}
      {harvestBom && (
        <div className={styles.modalOverlay} onClick={() => setHarvestBom(null)}>
          <form className={styles.modalBox} onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmHarvest}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Return Parts to Lab Shelf</h3>
              <button type="button" onClick={() => setHarvestBom(null)} style={{ background: "none", border: "none", cursor: "pointer" }}>
                <X size={18} />
              </button>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Part</th>
                    <th style={{ textAlign: "center" }}>Active</th>
                    <th style={{ width: 90 }}>Return Qty</th>
                    <th>Consumed</th>
                  </tr>
                </thead>
                <tbody>
                  {harvestRows.map((r, idx) => (
                    <tr key={r.allocationId}>
                      <td style={{ fontWeight: 700 }}>{r.partName}</td>
                      <td style={{ textAlign: "center" }}>{r.remaining}</td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={r.remaining}
                          disabled={r.markConsumed}
                          className={styles.input}
                          value={r.markConsumed ? 0 : r.returnQty}
                          onChange={(e) =>
                            setHarvestRows((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, returnQty: Math.min(row.remaining, Math.max(0, parseInt(e.target.value, 10) || 0)) }
                                  : row
                              )
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={r.markConsumed}
                          onChange={(e) =>
                            setHarvestRows((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, markConsumed: e.target.checked } : row))
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.83rem" }}>
              <input type="checkbox" checked={markBomDone} onChange={(e) => setMarkBomDone(e.target.checked)} />
              Mark BOM as Completed
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setHarvestBom(null)}>
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn} disabled={savingHarvest}>
                {savingHarvest ? "Updating..." : "Save Returns"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ReceiptLightbox
        url={receiptView?.url || null}
        title={receiptView?.title}
        onClose={() => setReceiptView(null)}
      />
    </div>
  );
}

export default function ProjectBomPage() {
  return (
    <Suspense fallback={<div style={{ padding: "2rem", color: "#6f665e" }}>Loading Project BOM...</div>}>
      <BomStudioContent />
    </Suspense>
  );
}
