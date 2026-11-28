import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { isOwner } from "@/lib/ownerAccess";
import {
  ArrowLeft,
  BadgeDollarSign,
  ExternalLink,
  Handshake,
  Link2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingCart,
  Users,
} from "lucide-react";

const TYPES = ["All", "Buyer", "Seller", "Link My Quarry"];
const STAGES = ["All", "New", "Reviewing", "Contacted", "Qualified", "Deal", "Connected", "Closed"];

export default function AdminLeadInbox() {
  const { user } = useAuth();
  const canViewLeads = Boolean(user?.role === "admin" || isOwner(user));
  const [loadError, setLoadError] = useState("");
  const [leads, setLeads] = useState([]);
  const [salesLeads, setSalesLeads] = useState([]);
  const [registeredAccounts, setRegisteredAccounts] = useState([]);
  const [accountsMayBeTruncated, setAccountsMayBeTruncated] = useState(false);
  const [salesUpdating, setSalesUpdating] = useState("");
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [stageFilter, setStageFilter] = useState("All");

  const load = async () => {
    if (!canViewLeads) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const response = await base44.functions.invoke("owner-lead-inbox", { action: "list" });
      const payload = response?.data || response || {};
      if (payload.error || !payload.success) throw new Error(payload.error || "Could not load leads.");
      setLeads(payload.quarryLeads || []);
      setSalesLeads(payload.salesLeads || []);
      setRegisteredAccounts(payload.registeredAccounts || []);
      setAccountsMayBeTruncated(Boolean(payload.accountsMayBeTruncated));
    } catch (error) {
      console.error("Failed to load private leads", error);
      setLoadError("Unable to load leads. Check that you are signed in to your S&S owner account, then refresh.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [user?.role, user?.email, user?.id]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((lead) => {
      const typeOk = typeFilter === "All" || lead.lead_type === typeFilter;
      const stageOk = stageFilter === "All" || lead.status === stageFilter;
      const haystack = [
        lead.name,
        lead.email,
        lead.phone,
        lead.company,
        lead.property_name,
        lead.mine_name,
        lead.msha_mine_id,
        lead.county,
        lead.state,
        lead.target_states,
        lead.target_counties,
        lead.target_commodities,
        lead.commodity,
      ].filter(Boolean).join(" ").toLowerCase();
      return typeOk && stageOk && (!q || haystack.includes(q));
    });
  }, [leads, query, typeFilter, stageFilter]);

  const filteredSales = useMemo(() => {
    const q = query.trim().toLowerCase();
    return salesLeads.filter((lead) => !q || [lead.name, lead.email, lead.company, lead.interest, lead.source, lead.notes].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [salesLeads, query]);

  const stats = useMemo(() => ({
    total: leads.length + salesLeads.length,
    inquiries: salesLeads.length,
    newCount: leads.filter((l) => l.status === "New").length + salesLeads.filter((l) => l.status === "New").length,
    buyers: leads.filter((l) => l.lead_type === "Buyer").length,
    sellers: leads.filter((l) => l.lead_type === "Seller").length,
    links: leads.filter((l) => l.lead_type === "Link My Quarry").length,
  }), [leads, salesLeads]);

  const setSalesStatus = async (lead, status) => {
    if (!lead?.id || status === lead.status) return;
    const previous = lead.status;
    setSalesUpdating(lead.id);
    setSalesLeads((rows) => rows.map((row) => row.id === lead.id ? { ...row, status } : row));
    try {
      const response = await base44.functions.invoke("owner-lead-inbox", { action: "update", entityName: "SalesLead", leadId: lead.id, status });
      const result = response?.data || response || {};
      if (!result.success) throw new Error(result.error || "Could not update lead.");
    } catch (error) {
      console.error("Failed to update website inquiry", error);
      setSalesLeads((rows) => rows.map((row) => row.id === lead.id ? { ...row, status: previous } : row));
    } finally {
      setSalesUpdating("");
    }
  };

  const setStatus = async (lead, status) => {
    if (!lead?.id || status === lead.status) return;
    const prior = lead.status;
    setUpdating(lead.id);
    setLeads((rows) => rows.map((row) => row.id === lead.id ? { ...row, status } : row));
    try {
      const response = await base44.functions.invoke("owner-lead-inbox", { action: "update", entityName: "QuarryLeadIntake", leadId: lead.id, status });
      const result = response?.data || response || {};
      if (!result.success) throw new Error(result.error || "Could not update lead.");
    } catch (error) {
      console.error("Failed to update lead stage", error);
      setLeads((rows) => rows.map((row) => row.id === lead.id ? { ...row, status: prior } : row));
    } finally {
      setUpdating("");
    }
  };

  if (!canViewLeads) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="mx-auto max-w-3xl rounded-2xl border border-border bg-card p-8 text-center">
          <ShieldAlert className="mx-auto h-9 w-9 text-muted-foreground" />
          <h1 className="mt-4 text-xl font-bold">Admin only</h1>
          <p className="mt-2 text-sm text-muted-foreground">The S&S lead inbox is private.</p>
          <Link to="/" className="mt-5 inline-block font-semibold text-sky-800 hover:underline">Back to quarry intelligence</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-28 lg:pb-10">
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-5 pb-4 sm:px-6">
          <Link to="/search" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Quarries
          </Link>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-6">
        {loadError && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{loadError}</p>}
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-700">Private S&S Admin</p>
          <h1 className="mt-2 font-heading text-3xl font-bold text-foreground sm:text-4xl">Lead Inbox</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">Registered customer accounts appear here alongside homepage, enterprise, buyer, seller and quarry-link requests. Follow up by email, review the request, and update each lead as you work.</p>
        </div>

        <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-6">
          <Stat icon={Users} label="All leads" value={stats.total} />
          <Stat icon={RefreshCw} label="New" value={stats.newCount} />
          <Stat icon={ShoppingCart} label="Buyers" value={stats.buyers} />
          <Stat icon={Handshake} label="Sellers" value={stats.sellers} />
          <Stat icon={Link2} label="Quarry links" value={stats.links} />
          <Stat icon={Mail} label="Website inquiries" value={stats.inquiries} />
        </div>

        <div className="mt-7 rounded-2xl border border-border bg-card p-4">
          <div className="grid gap-3 md:grid-cols-[1fr_180px_180px]">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, company, quarry, county, MSHA ID…" className="input w-full pl-9" />
            </label>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="input w-full">
              {TYPES.map((type) => <option key={type} value={type}>{type === "All" ? "All lead types" : type}</option>)}
            </select>
            <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="input w-full">
              {STAGES.map((stage) => <option key={stage} value={stage}>{stage === "All" ? "All stages" : stage}</option>)}
            </select>
          </div>
          <div className="mt-3 text-xs text-muted-foreground">Showing {filteredSales.length} of {salesLeads.length} website inquiries and {filtered.length} of {leads.length} quarry pipeline leads</div>
        </div>

        <section className="mt-8" aria-label="Registered customer accounts">
          <h2 className="font-heading text-xl font-bold text-foreground">Registered customer accounts ({registeredAccounts.length}{accountsMayBeTruncated ? '+' : ''})</h2>
          <p className="mt-1 text-sm text-muted-foreground">Every new account appears here automatically, even if the member never subscribes or sends an inquiry. These are account registrations, not marketing opt-ins.</p>
          {loading ? <p className="mt-4 text-sm text-muted-foreground">Loading accounts…</p> : <div className="mt-4 grid gap-3 sm:grid-cols-2">{registeredAccounts.filter((a) => [a.name, a.email].join(' ').toLowerCase().includes(query.trim().toLowerCase())).map((a) => <article key={a.id} className="rounded-xl border border-border bg-card p-4"><p className="font-semibold break-words">{a.name || a.email}</p><p className="text-sm break-words text-muted-foreground">{a.email}</p><p className="mt-2 text-xs text-muted-foreground">Registered {formatDate(a.created_date)}</p>{a.email && <a className="mt-2 inline-block text-sm font-semibold text-sky-700 underline" href={`mailto:${a.email}`}>Email member</a>}</article>)}</div>}
        </section>
        <section className="mt-8" aria-label="Website and enterprise inquiries">
          <h2 className="font-heading text-xl font-bold text-foreground">Homepage and enterprise inquiries</h2>
          <p className="mt-1 text-sm text-muted-foreground">Free information requests are stored here privately, even if the visitor never signs up or buys a subscription.</p>
          {loading ? <p className="mt-4 text-sm text-muted-foreground">Loading inquiries…</p> : filteredSales.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">No matching website inquiries yet.</p>
          ) : (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {filteredSales.map((lead) => <SalesInquiryCard key={lead.id} lead={lead} updating={salesUpdating === lead.id} onStatus={setSalesStatus} />)}
            </div>
          )}
        </section>

        <h2 className="mt-9 font-heading text-xl font-bold text-foreground">Quarry buyer, seller and link requests</h2>
        {loading ? (
          <div className="mt-6 rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">Loading leads…</div>
        ) : filtered.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-border p-12 text-center">
            <Users className="mx-auto h-8 w-8 text-muted-foreground" />
            <h2 className="mt-4 font-semibold text-foreground">No matching leads yet</h2>
            <p className="mt-2 text-sm text-muted-foreground">New buyer, seller and quarry-link submissions will show up here automatically.</p>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {filtered.map((lead) => <LeadCard key={lead.id} lead={lead} updating={updating === lead.id} onStatus={setStatus} />)}
          </div>
        )}
      </main>
    </div>
  );
}

function SalesInquiryCard({ lead, updating, onStatus }) {
  const stages = ["New", "Contacted", "Qualified", "Customer", "Closed"];
  const callbackNumber = String(lead.notes || "").match(/(?:^|\n)Phone:\s*([^\n]+)/)?.[1]?.trim();

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-sky-900">{lead.source === "Homepage Lead Form" ? "Homepage inquiry" : "Enterprise inquiry"}</span>
        <span className="text-xs text-slate-500">{formatDate(lead.created_at || lead.created_date)}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-lg font-bold text-slate-950">{lead.name || lead.email || "Website visitor"}</h3>
          {lead.company && <p className="mt-1 text-sm text-slate-600">{lead.company}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {lead.email && <a href={"mailto:" + lead.email} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-slate-50"><Mail className="h-4 w-4" /> Email</a>}
            {callbackNumber && <a href={"tel:" + callbackNumber.replace(/[^0-9+]/g, "")} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-slate-50"><Phone className="h-4 w-4" /> Call</a>}
          </div>
        </div>
        <label className="block text-xs font-semibold text-slate-700">
          Stage
          <select value={lead.status || "New"} disabled={updating} onChange={(e) => onStatus(lead, e.target.value)} className="input mt-1 block min-w-36 text-sm disabled:opacity-60">
            {stages.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-4 rounded-xl bg-slate-50 p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Inquiry details</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{lead.notes || lead.interest || "No details provided."}</p>
      </div>
    </article>
  );
}

function LeadCard({ lead, updating, onStatus }) {
  const isBuyer = lead.lead_type === "Buyer";
  const isSeller = lead.lead_type === "Seller";
  const TypeIcon = isBuyer ? ShoppingCart : isSeller ? Handshake : Link2;

  return (
    <article className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-1 text-xs font-bold text-white"><TypeIcon className="h-3.5 w-3.5" />{lead.lead_type}</span>
            <span className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs font-semibold text-foreground">{lead.status || "New"}</span>
            <span className="text-xs text-muted-foreground">{formatDate(lead.created_at || lead.created_date)}</span>
          </div>

          <h2 className="mt-3 text-xl font-bold text-foreground">{lead.name || lead.email || "Unnamed lead"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{[lead.company, lead.role_title].filter(Boolean).join(" · ") || "Individual lead"}</p>

          <div className="mt-4 flex flex-wrap gap-2">
            {lead.phone && <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground"><Phone className="h-4 w-4" /> Call</a>}
            {lead.email && <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground"><Mail className="h-4 w-4" /> Email</a>}
            {lead.mining_site_id && <Link to={`/mines/${lead.mining_site_id}`} className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900"><ExternalLink className="h-4 w-4" /> Open Quarry Record</Link>}
          </div>
        </div>

        <div className="w-full rounded-xl border border-border bg-muted/20 p-3 lg:w-48">
          <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pipeline stage</label>
          <select value={lead.status || "New"} disabled={updating} onChange={(e) => onStatus(lead, e.target.value)} className="input mt-1.5 w-full text-sm font-semibold disabled:opacity-50">
            {STAGES.filter((s) => s !== "All").map((stage) => <option key={stage} value={stage}>{stage}</option>)}
          </select>
        </div>
      </div>

      <div className="grid border-t border-border md:grid-cols-2 xl:grid-cols-4">
        <Info label="Contact" value={[lead.phone, lead.email].filter(Boolean).join(" · ")} />
        <Info label="Quarry / Property" value={lead.mine_name || lead.property_name || "—"} sub={lead.msha_mine_id ? `MSHA ${lead.msha_mine_id}` : ""} icon={MapPin} />
        {isBuyer ? (
          <Info label="Buyer Range" value={budgetRange(lead.min_budget, lead.max_budget)} sub={acreRange(lead.min_acres, lead.max_acres)} icon={BadgeDollarSign} />
        ) : isSeller ? (
          <Info label="Seller Ask" value={money(lead.asking_price)} sub={lead.acreage != null ? `${Number(lead.acreage).toLocaleString()} acres` : ""} icon={BadgeDollarSign} />
        ) : (
          <Info label="Relationship" value={lead.relationship_to_site || "—"} sub={lead.company || ""} icon={Link2} />
        )}
        <Info label="Timing / Area" value={isBuyer ? (lead.acquisition_timing || "—") : isSeller ? (lead.seller_timing || "—") : ([lead.county, lead.state].filter(Boolean).join(", ") || "—")} sub={isBuyer ? ([lead.target_counties, lead.target_states].filter(Boolean).join(" · ") || "") : ""} />
      </div>

      <div className="border-t border-border p-5 sm:p-6">
        <div className="grid gap-5 lg:grid-cols-2">
          {isBuyer && <>
            <TextBlock label="Rock / Commodity Wanted" value={lead.target_commodities} />
            <TextBlock label="Buyer Preferences" value={lead.asset_preferences} />
          </>}
          {isSeller && <>
            <TextBlock label="Commodity / Asset" value={[lead.commodity, lead.asset_type].filter(Boolean).join(" · ")} />
            <TextBlock label="Ownership / Mineral Rights" value={lead.ownership_summary} />
          </>}
          {!isBuyer && !isSeller && <>
            <TextBlock label="Quarry Link Request" value={lead.mine_name ? `${lead.mine_name}${lead.msha_mine_id ? ` · MSHA ${lead.msha_mine_id}` : ""}` : "No quarry name recorded"} />
            <TextBlock label="Link Notes" value={lead.link_notes} />
          </>}
        </div>
      </div>
    </article>
  );
}

function Stat({ icon: Icon, label, value }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground"><Icon className="h-4 w-4" />{label}</div><div className="mt-2 text-2xl font-bold text-foreground">{Number(value || 0).toLocaleString()}</div></div>;
}

function Info({ label, value, sub, icon: Icon }) {
  return <div className="border-b border-border p-4 last:border-b-0 md:border-b-0 md:border-r md:last:border-r-0"><div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{Icon && <Icon className="h-3.5 w-3.5" />}{label}</div><div className="mt-1 break-words text-sm font-semibold text-foreground">{value || "—"}</div>{sub && <div className="mt-1 break-words text-xs text-muted-foreground">{sub}</div>}</div>;
}

function TextBlock({ label, value }) {
  return <div><div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div><p className="mt-1 whitespace-pre-line text-sm leading-6 text-foreground">{value || "—"}</p></div>;
}

function money(value) {
  if (value == null || value === "") return "—";
  return Number(value).toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function budgetRange(min, max) {
  if (min == null && max == null) return "Budget not entered";
  if (min != null && max != null) return `${money(min)} – ${money(max)}`;
  if (min != null) return `${money(min)}+`;
  return `Up to ${money(max)}`;
}

function acreRange(min, max) {
  if (min == null && max == null) return "";
  if (min != null && max != null) return `${Number(min).toLocaleString()}–${Number(max).toLocaleString()} acres`;
  if (min != null) return `${Number(min).toLocaleString()}+ acres`;
  return `Up to ${Number(max).toLocaleString()} acres`;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}