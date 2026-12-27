"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  deleteDoc,
  serverTimestamp,
  increment,
} from "firebase/firestore";
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import styles from "./checkout.module.css";
import {
  Cpu,
  ArrowUpRight,
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Trophy,
  PlusCircle,
  Clock,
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

export default function CheckoutDashboard() {
  const { user, role, userData, canManage } = useAuth();
  const canManageStore = role === "admin" || canManage("manage_store");

  const [storeParts, setStoreParts] = useState<RelationalInventoryItem[]>([]);
  const [checkouts, setCheckouts] = useState<RelationalCheckout[]>([]);
  const [competitions, setCompetitions] = useState<any[]>([]);
  const [partRequests, setPartRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");

  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const flash = (text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast(null), 3500);
  };

  // Checkout Modal State
  const [selectedPart, setSelectedPart] = useState<RelationalInventoryItem | null>(null);
  const [checkoutQty, setCheckoutQty] = useState(1);
  const [checkoutNote, setCheckoutNote] = useState("");
  const [expectedReturnDate, setExpectedReturnDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split("T")[0];
  });
  const [linkedCompetitionId, setLinkedCompetitionId] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  // Request Missing Gear Modal State
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [reqPartName, setReqPartName] = useState("");
  const [reqCategory, setReqCategory] = useState<string>(STANDARD_INVENTORY_CATEGORIES[1]);
  const [reqQty, setReqQty] = useState(1);
  const [reqCost, setReqCost] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [reqCompId, setReqCompId] = useState("");
  const [submittingReq, setSubmittingReq] = useState(false);

  useEffect(() => {
    const unsubInventory = onSnapshot(
      collection(db, "inventory"),
      (snap) => {
        setStoreParts(snap.docs.map((d) => normalizeInventoryItem(d.id, d.data())));
        setLoading(false);
      },
      () => setLoading(false)
    );

    const unsubCheckouts = onSnapshot(collection(db, "checkouts"), (snap) => {
      setCheckouts(snap.docs.map((d) => normalizeCheckout(d.id, d.data())));
    });

    const unsubComps = onSnapshot(collection(db, "competitions"), (snap) => {
      setCompetitions(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const unsubReqs = onSnapshot(collection(db, "partRequests"), (snap) => {
      setPartRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubInventory();
      unsubCheckouts();
      unsubComps();
      unsubReqs();
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(STANDARD_INVENTORY_CATEGORIES);
    storeParts.forEach((p) => {
      if (p.category) set.add(normalizeInventoryCategory(p.category));
    });
    return ["All", ...Array.from(set)];
  }, [storeParts]);

  const filteredParts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return storeParts.filter((part) => {
      const cat = normalizeInventoryCategory(part.category);
      const matchesCategory = selectedCategory === "All" || cat === selectedCategory;
      const matchesSearch =
        !q ||
        part.name.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        (part.specs || "").toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [storeParts, selectedCategory, searchQuery]);

  const visibleCheckouts = useMemo(() => {
    if (canManageStore) return checkouts;
    return checkouts.filter((c) => c.checkedOutBy === user?.email || c.userId === user?.uid);
  }, [checkouts, canManageStore, user]);

  const overdueCheckouts = useMemo(
    () => visibleCheckouts.filter((c) => c.isOverdue),
    [visibleCheckouts]
  );

  const handleOpenCheckoutModal = (part: RelationalInventoryItem) => {
    if (part.quantity <= 0) return;
    setSelectedPart(part);
    setCheckoutQty(1);
    setCheckoutNote("");
    const d = new Date();
    d.setDate(d.getDate() + 7);
    setExpectedReturnDate(d.toISOString().split("T")[0]);
    setLinkedCompetitionId("");
  };

  const handleConfirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedPart) return;

    if (checkoutQty > selectedPart.quantity) {
      flash(`Only ${selectedPart.quantity} available on shelf.`, true);
      return;
    }

    const compObj = competitions.find((c) => c.id === linkedCompetitionId);
    setIsProcessing(true);
    try {
      await updateDoc(doc(db, "inventory", selectedPart.id), {
        quantity: increment(-checkoutQty),
      });

      await addDoc(collection(db, "checkouts"), {
        partId: selectedPart.id,
        partName: selectedPart.name,
        category: normalizeInventoryCategory(selectedPart.category),
        quantity: checkoutQty,
        checkedOutBy: user.email,
        userId: user.uid,
        userName: userData?.name || user.displayName || user.email?.split("@")[0] || "Club Member",
        checkedOutAt: serverTimestamp(),
        expectedReturnDate: expectedReturnDate || null,
        competitionId: linkedCompetitionId || null,
        competitionName: compObj ? compObj.name : null,
        status: "Checked Out",
        notes: checkoutNote.trim(),
      });

      setSelectedPart(null);
      flash(`Checked out ${checkoutQty}x ${selectedPart.name}.`);
    } catch (err: any) {
      flash("Checkout failed: " + (err?.message || "Unknown error"), true);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReturn = async (checkout: RelationalCheckout) => {
    if (!window.confirm(`Return ${checkout.quantity}x ${checkout.partName} to lab shelf?`)) return;

    try {
      await updateDoc(doc(db, "inventory", checkout.partId), {
        quantity: increment(checkout.quantity || 1),
      });
      await deleteDoc(doc(db, "checkouts", checkout.id));
      flash(`Returned ${checkout.quantity}x ${checkout.partName}.`);
    } catch (err: any) {
      flash("Return failed: " + (err?.message || "Unknown error"), true);
    }
  };

  const handleSubmitHardwareRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reqPartName.trim()) return;
    setSubmittingReq(true);
    const compObj = competitions.find((c) => c.id === reqCompId);
    const estTotal = (Number(reqCost) || 0) * Math.max(1, reqQty);
    try {
      await addDoc(collection(db, "partRequests"), {
        partName: reqPartName.trim(),
        category: normalizeInventoryCategory(reqCategory),
        quantity: Math.max(1, reqQty),
        estimatedUnitCost: Number(reqCost) || 0,
        estimatedTotalCost: estTotal,
        reason: reqReason.trim() || "Equipment Checkout request",
        competitionId: reqCompId || null,
        competitionName: compObj ? compObj.name : null,
        requestedBy: user.email,
        requestedByName: userData?.name || user.displayName || user.email,
        status: "pending",
        createdAt: new Date().toISOString(),
      });

      setShowRequestModal(false);
      setReqPartName("");
      setReqQty(1);
      setReqCost("");
      setReqReason("");
      setReqCompId("");
      flash("Request submitted. For competition purchases, use Project BOM.");
    } catch {
      flash("Failed to submit request.", true);
    } finally {
      setSubmittingReq(false);
    }
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return "Recently";
    try {
      const d = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch {
      return "Recently";
    }
  };

  if (loading) {
    return (
      <div style={{ padding: "3rem", textAlign: "center", color: "#6f665e" }}>
        Loading lab equipment...
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>
            <Cpu size={26} color="#84243a" />
            Equipment Checkout
          </h1>
          <p className={styles.subtitle}>
            Sign out tools and components from the lab shelf and track returns.
          </p>
        </div>
        <div className={styles.headerActions} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            onClick={() => setShowRequestModal(true)}
            className={styles.btnCheckout}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", padding: "0.5rem 0.9rem" }}
          >
            <PlusCircle size={15} /> Request Part
          </button>
          <Link href="/dashboard/bom" className={styles.storeLinkBtn}>
            <span>Project BOM</span>
            <ArrowUpRight size={15} />
          </Link>
          <Link href="/dashboard/inventory" className={styles.storeLinkBtn}>
            <span>Inventory</span>
            <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>

      {toast && (
        <div
          style={{
            padding: "0.65rem 1rem",
            borderRadius: 8,
            marginBottom: "1rem",
            fontSize: "0.84rem",
            fontWeight: 700,
            background: toast.error ? "#fef2f2" : "#ecfdf5",
            border: `1px solid ${toast.error ? "#fecaca" : "#a7f3d0"}`,
            color: toast.error ? "#b91c1c" : "#065f46",
          }}
        >
          {toast.text}
        </div>
      )}

      {overdueCheckouts.length > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "1rem",
            padding: "0.8rem 1rem",
            marginBottom: "1rem",
            borderRadius: 10,
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <AlertTriangle size={18} color="#dc2626" />
            <span style={{ fontSize: "0.84rem" }}>
              <strong>{overdueCheckouts.length} overdue item(s):</strong>{" "}
              {overdueCheckouts.map((c) => `${c.partName} (${c.userName})`).join(", ")}
            </span>
          </div>
        </div>
      )}

      <div className={styles.controlsBar}>
        <div style={{ position: "relative" }}>
          <Search size={17} color="#8a7f74" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)" }} />
          <input
            type="text"
            placeholder="Search parts..."
            className={styles.searchBar}
            style={{ paddingLeft: "2.3rem" }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className={styles.categoryPills} style={{ flexWrap: "wrap" }}>
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`${styles.categoryPill} ${selectedCategory === cat ? styles.categoryPillActive : ""}`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.grid}>
        <div>
          <div className={styles.sectionTitle}>
            <span>Available Lab Components</span>
            <span className={styles.countBadge}>{filteredParts.length} items</span>
          </div>

          <div className={styles.panel}>
            {filteredParts.length === 0 ? (
              <div className={styles.emptyState}>
                <Cpu size={36} color="#8a7f74" style={{ opacity: 0.5 }} />
                <div className={styles.emptyStateTitle}>No matching components</div>
                <div className={styles.emptyStateDesc}>Try a different search term or category.</div>
              </div>
            ) : (
              <div className={styles.list}>
                {filteredParts.map((part) => {
                  const isAvailable = part.quantity > 0;
                  const isLow = isAvailable && isLowStockItem(part);
                  return (
                    <div key={part.id} className={styles.itemCard}>
                      <div className={styles.itemInfo}>
                        <div className={styles.itemName}>{part.name}</div>
                        {part.specs && (
                          <div style={{ fontSize: "0.74rem", color: "#6f665e", marginBottom: 3 }}>
                            {part.specs}
                          </div>
                        )}
                        <div className={styles.metaRow}>
                          <span className={styles.categoryTag}>{part.category}</span>
                          <span className={`${styles.stockBadge} ${isAvailable ? styles.stockInStock : styles.stockOut}`}>
                            {isAvailable ? `${part.quantity} on shelf` : "Out of Stock"}
                          </span>
                          {isLow && (
                            <span style={{ fontSize: "0.7rem", color: "#b45309", fontWeight: 700 }}>
                              Low Stock
                            </span>
                          )}
                          {part.price ? (
                            <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                              ৳{part.price.toLocaleString()}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {isAvailable ? (
                        <button className={styles.btnCheckout} onClick={() => handleOpenCheckoutModal(part)}>
                          Check Out
                        </button>
                      ) : (
                        <button
                          className={styles.btnReturn}
                          onClick={() => {
                            setReqPartName(part.name);
                            setReqCategory(part.category);
                            setReqCost(String(part.price || ""));
                            setShowRequestModal(true);
                          }}
                        >
                          Request Restock
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div>
            <div className={styles.sectionTitle}>
              <span>{canManageStore ? "Active Checkouts" : "My Checkouts"}</span>
              <span className={styles.countBadge}>{visibleCheckouts.length} active</span>
            </div>

            <div className={styles.panel}>
              {visibleCheckouts.length === 0 ? (
                <div className={styles.emptyState}>
                  <CheckCircle2 size={36} color="#8a7f74" style={{ opacity: 0.5 }} />
                  <div className={styles.emptyStateTitle}>No active checkouts</div>
                  <div className={styles.emptyStateDesc}>All lab equipment is currently on the shelf.</div>
                </div>
              ) : (
                <div className={styles.list}>
                  {visibleCheckouts.map((item) => {
                    const canReturnThis =
                      canManageStore || item.checkedOutBy === user?.email || item.userId === user?.uid;
                    return (
                      <div
                        key={item.id}
                        className={styles.itemCard}
                        style={item.isOverdue ? { borderColor: "#fecaca", background: "#fef2f2" } : undefined}
                      >
                        <div className={styles.itemInfo}>
                          <div className={styles.itemName} style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                            <span>
                              {item.quantity > 1 ? `${item.quantity}x ` : ""}
                              {item.partName}
                            </span>
                            {item.isOverdue && (
                              <span style={{ fontSize: "0.66rem", padding: "0.12rem 0.45rem", borderRadius: 999, background: "#fee2e2", color: "#b91c1c", fontWeight: 700 }}>
                                Overdue
                              </span>
                            )}
                          </div>
                          <div className={styles.metaRow}>
                            <span className={styles.categoryTag}>{item.category}</span>
                            <span style={{ fontSize: "0.74rem", color: "#6f665e" }}>
                              Out: {formatDate(item.checkedOutAt)}
                            </span>
                            {item.expectedReturnDate && (
                              <span style={{ fontSize: "0.73rem", color: item.isOverdue ? "#b91c1c" : "#9c6f18", display: "inline-flex", alignItems: "center", gap: 3 }}>
                                <Calendar size={11} /> Due: {item.expectedReturnDate}
                              </span>
                            )}
                          </div>
                          <div className={styles.itemDesc}>
                            With: <span className={styles.borrowerTag}>{item.userName || item.checkedOutBy}</span>
                            {item.competitionName && (
                              <div style={{ fontSize: "0.74rem", color: "#9c6f18", marginTop: 2, display: "flex", alignItems: "center", gap: 3 }}>
                                <Trophy size={11} /> {item.competitionName}
                              </div>
                            )}
                            {item.notes && (
                              <div style={{ fontStyle: "italic", marginTop: 2, color: "#6f665e" }}>
                                &ldquo;{item.notes}&rdquo;
                              </div>
                            )}
                          </div>
                        </div>

                        {canReturnThis && (
                          <button className={styles.btnReturn} onClick={() => handleReturn(item)}>
                            Return
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {partRequests.length > 0 && (
            <div>
              <div className={styles.sectionTitle}>
                <span>Recent Part Requests</span>
                <span className={styles.countBadge}>{partRequests.length}</span>
              </div>
              <div className={styles.panel}>
                <div className={styles.list}>
                  {partRequests.slice(0, 6).map((req) => (
                    <div key={req.id} className={styles.itemCard}>
                      <div className={styles.itemInfo}>
                        <div className={styles.itemName}>
                          {req.quantity || 1}x {req.partName}
                        </div>
                        <div className={styles.metaRow}>
                          <span className={styles.categoryTag}>{req.category || "General"}</span>
                          {req.estimatedTotalCost > 0 && (
                            <span style={{ fontSize: "0.74rem", color: "#9c6f18", fontWeight: 700 }}>
                              Est. ৳{req.estimatedTotalCost.toLocaleString()}
                            </span>
                          )}
                          <span style={{ fontSize: "0.72rem", color: "#6f665e", display: "inline-flex", alignItems: "center", gap: 3 }}>
                            <Clock size={11} /> {req.status || "pending"}
                          </span>
                        </div>
                        <div className={styles.itemDesc}>
                          By {req.requestedByName || req.requestedBy}
                          {req.competitionName ? ` · ${req.competitionName}` : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Checkout Modal (Warm Ivory summary box) */}
      {selectedPart && (
        <div className={styles.modalOverlay} onClick={() => setSelectedPart(null)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitle}>Check Out Component</div>
              <button className={styles.closeBtn} onClick={() => setSelectedPart(null)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmCheckout}>
              <div
                style={{
                  marginBottom: "1.1rem",
                  padding: "0.85rem 1rem",
                  background: "#faf8f4",
                  border: "1px solid #dfd7cc",
                  borderRadius: 10,
                }}
              >
                <div style={{ fontWeight: 800, fontSize: "1rem", color: "#27211d" }}>
                  {selectedPart.name}
                </div>
                <div style={{ fontSize: "0.82rem", color: "#84243a", fontWeight: 600, marginTop: 3 }}>
                  {selectedPart.quantity} available on shelf
                </div>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label}>Quantity</label>
                <input
                  type="number"
                  min={1}
                  max={selectedPart.quantity}
                  value={checkoutQty}
                  onChange={(e) =>
                    setCheckoutQty(Math.max(1, Math.min(selectedPart.quantity, parseInt(e.target.value, 10) || 1)))
                  }
                  className={styles.input}
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label}>Return Date</label>
                <input
                  type="date"
                  value={expectedReturnDate}
                  onChange={(e) => setExpectedReturnDate(e.target.value)}
                  className={styles.input}
                  required
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label}>Competition / Project (Optional)</label>
                <select
                  value={linkedCompetitionId}
                  onChange={(e) => setLinkedCompetitionId(e.target.value)}
                  className={styles.input}
                >
                  <option value="">General Lab Work</option>
                  {competitions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label}>Note</label>
                <input
                  type="text"
                  placeholder="Optional note"
                  value={checkoutNote}
                  onChange={(e) => setCheckoutNote(e.target.value)}
                  className={styles.input}
                />
              </div>

              <div className={styles.modalActions}>
                <button type="button" className={styles.btnSecondary} onClick={() => setSelectedPart(null)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary} disabled={isProcessing}>
                  {isProcessing ? "Checking out..." : `Confirm Checkout (${checkoutQty})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Request Missing Part Modal */}
      {showRequestModal && (
        <div className={styles.modalOverlay} onClick={() => setShowRequestModal(false)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitle}>Request Missing Part</div>
              <button className={styles.closeBtn} onClick={() => setShowRequestModal(false)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmitHardwareRequest}>
              <div className={styles.formGroup}>
                <label className={styles.label}>Component Name</label>
                <input
                  type="text"
                  required
                  placeholder="Component name"
                  value={reqPartName}
                  onChange={(e) => setReqPartName(e.target.value)}
                  className={styles.input}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Category</label>
                  <select value={reqCategory} onChange={(e) => setReqCategory(e.target.value)} className={styles.input}>
                    {STANDARD_INVENTORY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Quantity</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={reqQty}
                    onChange={(e) => setReqQty(Number(e.target.value))}
                    className={styles.input}
                  />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Est. Unit Cost (BDT)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={reqCost}
                    onChange={(e) => setReqCost(e.target.value)}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Competition</label>
                  <select value={reqCompId} onChange={(e) => setReqCompId(e.target.value)} className={styles.input}>
                    <option value="">General Lab Stock</option>
                    {competitions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className={styles.formGroup}>
                <label className={styles.label}>Purpose</label>
                <input
                  type="text"
                  required
                  placeholder="Where will this be used?"
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                  className={styles.input}
                />
              </div>
              <div className={styles.modalActions}>
                <button type="button" className={styles.btnSecondary} onClick={() => setShowRequestModal(false)}>
                  Cancel
                </button>
                <button type="submit" className={styles.btnPrimary} disabled={submittingReq}>
                  {submittingReq ? "Submitting..." : "Submit Request"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
