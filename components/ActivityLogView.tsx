import React, { useState, useMemo } from 'react';
import { 
  History, 
  Search, 
  Filter, 
  Calendar, 
  User, 
  Trash2, 
  PlusCircle, 
  Edit3, 
  Lock, 
  Unlock, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Download, 
  RotateCcw, 
  AlertTriangle, 
  X, 
  Eye, 
  ShieldAlert, 
  Layers,
  Tag,
  Truck,
  Users,
  ArrowRight,
  Package,
  FileText,
  MapPin,
  Sparkles,
  Printer,
  ChevronRight,
  HelpCircle,
  FileSpreadsheet
} from 'lucide-react';
import { ActivityLog, ActionType, EntityType, Job, UserProfile, UserRole } from '../types';
import { getCleanJobNo, safeLocalStorage } from '../utils';

interface ActivityLogViewProps {
  logs: ActivityLog[];
  jobs?: Job[];
  allUsers: UserProfile[];
  currentUser: UserProfile;
  activeBranch?: string;
  onRestoreItem?: (log: ActivityLog) => void;
  onRefreshLogs?: () => void;
}

interface ParsedImpactReason {
  userActionDescription: string;
  affectedSummary: string;
  reasonText: string;
  diffItems: { label: string; from: string; to: string }[];
}

export const ActivityLogView: React.FC<ActivityLogViewProps> = ({
  logs,
  jobs = [],
  allUsers,
  currentUser,
  activeBranch = 'UAE',
  onRestoreItem,
  onRefreshLogs
}) => {
  // Navigation / View Mode: 'AUDIT_TRAIL' or 'JOB_LIFECYCLE'
  const [viewMode, setViewMode] = useState<'AUDIT_TRAIL' | 'JOB_LIFECYCLE'>('AUDIT_TRAIL');

  // Search & Filters State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedUserId, setSelectedUserId] = useState<string>('ALL');
  const [selectedActionType, setSelectedActionType] = useState<string>('ALL');
  const [selectedEntityType, setSelectedEntityType] = useState<string>('ALL');

  // Specific Job Number for Illustrative Lifecycle Journey
  const [selectedJobNo, setSelectedJobNo] = useState<string>('');
  const [jobLifecycleSearchInput, setJobLifecycleSearchInput] = useState<string>('');
  
  // Date Filters
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [datePreset, setDatePreset] = useState<'ALL' | 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH'>('ALL');

  // Inspection modal for raw payload data
  const [inspectingLog, setInspectingLog] = useState<ActivityLog | null>(null);

  // Quick Preset Handler
  const handleSetPreset = (preset: 'ALL' | 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH') => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    if (preset === 'ALL') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'TODAY') {
      setFromDate(todayStr);
      setToDate(todayStr);
    } else if (preset === 'YESTERDAY') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = y.toISOString().split('T')[0];
      setFromDate(yStr);
      setToDate(yStr);
    } else if (preset === 'WEEK') {
      const w = new Date();
      w.setDate(w.getDate() - 7);
      setFromDate(w.toISOString().split('T')[0]);
      setToDate(todayStr);
    } else if (preset === 'MONTH') {
      const m = new Date();
      m.setDate(m.getDate() - 30);
      setFromDate(m.toISOString().split('T')[0]);
      setToDate(todayStr);
    }
  };

  const isAdmin = currentUser.role === UserRole.ADMIN || String(currentUser.role).toUpperCase() === 'ADMIN';

  // Merge users from allUsers + any distinct users recorded in logs
  const userOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; subtitle: string }>();
    allUsers.forEach(u => {
      map.set(u.id, { id: u.id, name: u.name, subtitle: u.employee_id || u.role });
    });
    logs.forEach(log => {
      if (log.user_name) {
        const alreadyExists = Array.from(map.values()).some(
          v => v.name.toLowerCase() === log.user_name.toLowerCase() || (log.user_id && v.id === log.user_id)
        );
        if (!alreadyExists) {
          const key = log.user_id || log.user_name;
          map.set(key, {
            id: key,
            name: log.user_name,
            subtitle: log.user_role || 'User'
          });
        }
      }
    });
    return Array.from(map.values());
  }, [allUsers, logs]);

  // Helper to parse detailed impact and reasons from a log
  const parseImpactAndReason = (log: ActivityLog): ParsedImpactReason => {
    const diffs: { label: string; from: string; to: string }[] = [];
    let affectedSummary = log.affected_summary || '';
    let reasonText = log.reason || '';
    let userActionDescription = log.details || '';

    const prev = log.previous_data;
    const next = log.new_data;

    if (prev && next && typeof prev === 'object' && typeof next === 'object') {
      if (prev.job_date !== next.job_date && next.job_date) {
        diffs.push({ label: 'Job Date', from: String(prev.job_date || 'N/A'), to: String(next.job_date) });
      }
      if (prev.team_leader !== next.team_leader && next.team_leader !== undefined) {
        diffs.push({ label: 'Team Leader', from: String(prev.team_leader || 'None'), to: String(next.team_leader || 'None') });
      }
      if (JSON.stringify(prev.vehicles || []) !== JSON.stringify(next.vehicles || [])) {
        diffs.push({ 
          label: 'Vehicles', 
          from: Array.isArray(prev.vehicles) ? prev.vehicles.join(', ') || 'None' : String(prev.vehicle || 'None'), 
          to: Array.isArray(next.vehicles) ? next.vehicles.join(', ') || 'None' : String(next.vehicle || 'None')
        });
      }
      if (JSON.stringify(prev.writer_crew || []) !== JSON.stringify(next.writer_crew || [])) {
        diffs.push({ 
          label: 'Writer Crew', 
          from: Array.isArray(prev.writer_crew) ? `${prev.writer_crew.length} members` : '0', 
          to: Array.isArray(next.writer_crew) ? `${next.writer_crew.length} members` : '0'
        });
      }
      if (prev.volume_cbm !== next.volume_cbm && next.volume_cbm !== undefined) {
        diffs.push({ label: 'Volume (CBM)', from: `${prev.volume_cbm ?? 0} CBM`, to: `${next.volume_cbm ?? 0} CBM` });
      }
      if (prev.duration !== next.duration && next.duration !== undefined) {
        diffs.push({ label: 'Duration', from: `${prev.duration || 1} day(s)`, to: `${next.duration || 1} day(s)` });
      }
      if (prev.status !== next.status && next.status) {
        diffs.push({ label: 'Status', from: String(prev.status), to: String(next.status) });
      }
      if (prev.is_locked !== next.is_locked && next.is_locked !== undefined) {
        diffs.push({ label: 'Schedule Lock', from: prev.is_locked ? 'Locked' : 'Unlocked', to: next.is_locked ? 'Locked' : 'Unlocked' });
      }
      if (prev.location !== next.location && next.location) {
        diffs.push({ label: 'Location', from: String(prev.location || 'N/A'), to: String(next.location) });
      }
    }

    if (!affectedSummary) {
      if (diffs.length > 0) {
        affectedSummary = diffs.map(d => `${d.label}: ${d.from} → ${d.to}`).join(' • ');
      } else if (log.action_type === 'CREATE') {
        affectedSummary = `Created new record #${log.entity_id} in system`;
      } else if (log.action_type === 'DELETE') {
        affectedSummary = `Record #${log.entity_id} removed from active operations. Snapshot archived for disaster recovery.`;
      } else if (log.action_type === 'ALLOCATE') {
        affectedSummary = `Crew and vehicle fleet assigned to job operations`;
      } else if (log.action_type === 'LOCK') {
        affectedSummary = `Operational changes restricted to supervisors only`;
      } else if (log.action_type === 'UNLOCK') {
        affectedSummary = `Editing unlocked for dispatch and coordinator updates`;
      } else if (log.action_type === 'RESTORE') {
        affectedSummary = `Record restored from backup archive into active operations`;
      } else {
        affectedSummary = log.entity_title ? `Affected item: "${log.entity_title}" (#${log.entity_id})` : `Affected record #${log.entity_id}`;
      }
    }

    if (!reasonText) {
      if (log.action_type === 'CREATE') {
        reasonText = 'New customer booking intake / operational entry';
      } else if (log.action_type === 'ALLOCATE') {
        reasonText = 'Resource & fleet dispatch assignment for field execution';
      } else if (log.action_type === 'DELETE') {
        reasonText = 'Administrative removal / record cancellation';
      } else if (log.action_type === 'LOCK') {
        reasonText = 'Supervisor finalized schedule to prevent conflicting edits';
      } else if (log.action_type === 'UNLOCK') {
        reasonText = 'Supervisor permitted schedule revision by operational team';
      } else if (log.action_type === 'APPROVE') {
        reasonText = 'Supervisor authorized queue request';
      } else if (log.action_type === 'REJECT') {
        reasonText = 'Supervisor rejected queue request';
      } else if (log.action_type === 'RESTORE') {
        reasonText = 'Recovery from disaster recovery archive';
      } else if (diffs.some(d => d.label === 'Job Date')) {
        reasonText = 'Client requested reschedule / operational date adjustment';
      } else if (diffs.some(d => d.label === 'Vehicles' || d.label === 'Team Leader' || d.label === 'Writer Crew')) {
        reasonText = 'Fleet re-balancing / crew dispatch adjustment';
      } else {
        reasonText = 'Operational details modification';
      }
    }

    return {
      userActionDescription,
      affectedSummary,
      reasonText,
      diffItems: diffs
    };
  };

  // Filtered Logs
  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      // User filter
      if (selectedUserId !== 'ALL') {
        const matchedUserObj = userOptions.find(u => u.id === selectedUserId);
        const matchId = log.user_id === selectedUserId;
        const matchName = log.user_name && (
          log.user_name === selectedUserId ||
          (matchedUserObj && log.user_name.toLowerCase() === matchedUserObj.name.toLowerCase())
        );
        if (!matchId && !matchName) return false;
      }

      // Action type filter
      if (selectedActionType !== 'ALL') {
        if (selectedActionType === 'LOCK_UNLOCK') {
          if (log.action_type !== 'LOCK' && log.action_type !== 'UNLOCK') return false;
        } else if (selectedActionType === 'APPROVE_REJECT') {
          if (log.action_type !== 'APPROVE' && log.action_type !== 'REJECT') return false;
        } else if (log.action_type !== selectedActionType) {
          return false;
        }
      }

      // Entity module filter
      if (selectedEntityType !== 'ALL' && log.entity_type !== selectedEntityType) {
        return false;
      }

      // Date Range filter
      if (fromDate || toDate) {
        const logDate = new Date(log.timestamp).toISOString().split('T')[0];
        if (fromDate && logDate < fromDate) return false;
        if (toDate && logDate > toDate) return false;
      }

      // Text Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const cleanQ = getCleanJobNo(q);
        const matchId = log.entity_id?.toLowerCase().includes(q) || (cleanQ && getCleanJobNo(log.entity_id).toLowerCase().includes(cleanQ));
        const matchTitle = log.entity_title?.toLowerCase().includes(q);
        const matchUser = log.user_name?.toLowerCase().includes(q);
        const matchDetails = log.details?.toLowerCase().includes(q);
        const matchReason = log.reason?.toLowerCase().includes(q);
        const matchAffected = log.affected_summary?.toLowerCase().includes(q);
        if (!matchId && !matchTitle && !matchUser && !matchDetails && !matchReason && !matchAffected) {
          return false;
        }
      }

      return true;
    });
  }, [logs, selectedUserId, selectedActionType, selectedEntityType, fromDate, toDate, searchQuery, userOptions]);

  // Statistics
  const totalDeletions = useMemo(() => logs.filter(l => l.action_type === 'DELETE').length, [logs]);
  const totalModifications = useMemo(() => logs.filter(l => l.action_type === 'UPDATE' || l.action_type === 'EDIT' || l.action_type === 'ALLOCATE').length, [logs]);
  const uniqueActiveUsers = useMemo(() => new Set(logs.map(l => l.user_name)).size, [logs]);

  // Extract distinct Job Numbers that appear in logs or active jobs for quick suggestions
  const recentJobNumbers = useMemo(() => {
    const set = new Set<string>();
    jobs.slice(0, 10).forEach(j => {
      const clean = getCleanJobNo(j.id);
      if (clean) set.add(clean);
    });
    logs.forEach(l => {
      if (l.entity_type === 'Job Schedule' || l.entity_type === 'Warehouse Activity') {
        const clean = getCleanJobNo(l.entity_id);
        if (clean && set.size < 12) set.add(clean);
      }
    });
    return Array.from(set).slice(0, 8);
  }, [jobs, logs]);

  // Lifecycle events for the currently selected Job Number (chronological from beginning to end)
  const jobLifecycleData = useMemo(() => {
    if (!selectedJobNo.trim()) return null;
    const cleanTarget = getCleanJobNo(selectedJobNo).toLowerCase();
    if (!cleanTarget) return null;

    // 1. Gather all logs matching this job number
    const matchingLogs = logs
      .filter(l => {
        if (!l.entity_id) return false;
        const cleanL = getCleanJobNo(l.entity_id).toLowerCase();
        return cleanL === cleanTarget || l.entity_id.toLowerCase().includes(cleanTarget);
      })
      .sort((a, b) => a.timestamp - b.timestamp); // Chronological: Beginning to End

    // 2. Correlate with active jobs or archived jobs
    const currentActiveJob = jobs.find(j => getCleanJobNo(j.id).toLowerCase() === cleanTarget || j.id.toLowerCase() === cleanTarget);

    // 3. Check if there are multi-day siblings
    const relatedDays = jobs.filter(j => getCleanJobNo(j.id).toLowerCase() === cleanTarget);

    // 4. Check deleted jobs archive
    let archivedRecord: any = null;
    try {
      const keys = safeLocalStorage.getAllKeys();
      keys.forEach(k => {
        if (k.startsWith('writer_deleted_jobs_archive')) {
          const raw = safeLocalStorage.getItem(k);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              const found = parsed.find((p: any) => getCleanJobNo(p.id).toLowerCase() === cleanTarget);
              if (found) archivedRecord = found;
            }
          }
        }
      });
    } catch (_) {}

    return {
      targetJobNo: selectedJobNo,
      cleanJobNo: cleanTarget,
      logs: matchingLogs,
      activeJob: currentActiveJob,
      relatedDays,
      archivedRecord,
      isDeleted: !currentActiveJob && (matchingLogs.some(l => l.action_type === 'DELETE') || !!archivedRecord)
    };
  }, [selectedJobNo, logs, jobs]);

  // Open Job Lifecycle view for a specific job number
  const handleOpenJobLifecycle = (jobId: string) => {
    const clean = getCleanJobNo(jobId) || jobId;
    setSelectedJobNo(clean);
    setJobLifecycleSearchInput(clean);
    setViewMode('JOB_LIFECYCLE');
  };

  // Export CSV
  const handleExportCSV = () => {
    let csv = "\uFEFF"; // BOM
    csv += "Log ID,Date & Time,USER,ACTION TAKEN (WHAT HE DONE),AFFECTED CHANGES,REASON / IMPACT,MODULE,ENTITY ID,ENTITY TITLE\n";
    filteredLogs.forEach(l => {
      const dt = new Date(l.timestamp).toLocaleString();
      const parsed = parseImpactAndReason(l);
      csv += `"${l.id}","${dt}","${l.user_name} (${l.user_role || 'User'})","${parsed.userActionDescription.replace(/"/g, '""')}","${parsed.affectedSummary.replace(/"/g, '""')}","${parsed.reasonText.replace(/"/g, '""')}","${l.entity_type}","${l.entity_id}","${(l.entity_title || '').replace(/"/g, '""')}"\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `activity_audit_log_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper badge color
  const getActionBadge = (action: ActionType) => {
    switch (action) {
      case 'CREATE':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg"><PlusCircle className="w-3 h-3" /> Created</span>;
      case 'UPDATE':
      case 'EDIT':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg"><Edit3 className="w-3 h-3" /> Updated</span>;
      case 'DELETE':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg"><Trash2 className="w-3 h-3" /> Deleted</span>;
      case 'ALLOCATE':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg"><Truck className="w-3 h-3" /> Allocation</span>;
      case 'LOCK':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-lg"><Lock className="w-3 h-3" /> Locked</span>;
      case 'UNLOCK':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg"><Unlock className="w-3 h-3" /> Unlocked</span>;
      case 'APPROVE':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-teal-50 text-teal-700 border border-teal-200 rounded-lg"><CheckCircle2 className="w-3 h-3" /> Approved</span>;
      case 'REJECT':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-lg"><XCircle className="w-3 h-3" /> Rejected</span>;
      case 'RESTORE':
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg"><RotateCcw className="w-3 h-3" /> Restored</span>;
      default:
        return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded-lg"><Tag className="w-3 h-3" /> {action}</span>;
    }
  };

  return (
    <div className="space-y-6 pb-20 animate-in fade-in duration-300">
      {/* Top Banner Header */}
      <div className="bg-slate-900 rounded-3xl p-6 md:p-8 text-white shadow-xl relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 z-10">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-blue-600/30 rounded-2xl border border-blue-400/30 flex items-center justify-center">
              <History className="w-6 h-6 text-blue-400" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl md:text-3xl font-black tracking-tight">Activity Audit Log</h1>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 rounded-full text-[11px] font-bold">
                  <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" /> Comprehensive Audit Trail ({activeBranch})
                </span>
              </div>
              <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mt-1">
                Concrete Record Tracking: User • Descriptive Action • Date • Affected Changes & Reasons
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 z-10">
          {/* View Mode Toggle */}
          <div className="flex items-center bg-slate-800 p-1 rounded-2xl border border-slate-700">
            <button
              onClick={() => setViewMode('AUDIT_TRAIL')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
                viewMode === 'AUDIT_TRAIL'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> All Audit Logs
            </button>
            <button
              onClick={() => {
                setViewMode('JOB_LIFECYCLE');
                if (!selectedJobNo && recentJobNumbers.length > 0) {
                  setSelectedJobNo(recentJobNumbers[0]);
                  setJobLifecycleSearchInput(recentJobNumbers[0]);
                }
              }}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
                viewMode === 'JOB_LIFECYCLE'
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" /> Job Lifecycle (Beginning to End)
            </button>
          </div>

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all border border-slate-700 shadow-sm"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
          {onRefreshLogs && (
            <button
              onClick={onRefreshLogs}
              className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition-all border border-slate-700"
              title="Refresh Activity Logs"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Decorative background blur */}
        <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-blue-600/10 rounded-full blur-3xl pointer-events-none"></div>
      </div>

      {/* KPI Diagnostic Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Total System Operations</p>
            <h3 className="text-2xl font-black text-slate-900 mt-1">{logs.length}</h3>
            <p className="text-[10px] font-bold text-emerald-600 mt-0.5">Chronologically sequenced</p>
          </div>
          <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center">
            <Layers className="w-6 h-6 text-slate-600" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Deletions Backed Up</p>
            <h3 className="text-2xl font-black text-rose-600 mt-1">{totalDeletions}</h3>
            <p className="text-[10px] font-bold text-rose-500 mt-0.5">1-click restore ready</p>
          </div>
          <div className="w-12 h-12 bg-rose-50 rounded-xl flex items-center justify-center">
            <ShieldAlert className="w-6 h-6 text-rose-600" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Edits & Allocations</p>
            <h3 className="text-2xl font-black text-amber-600 mt-1">{totalModifications}</h3>
            <p className="text-[10px] font-bold text-amber-600 mt-0.5">Includes crew & fleet dispatch</p>
          </div>
          <div className="w-12 h-12 bg-amber-50 rounded-xl flex items-center justify-center">
            <Edit3 className="w-6 h-6 text-amber-600" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Active System Operators</p>
            <h3 className="text-2xl font-black text-blue-600 mt-1">{uniqueActiveUsers}</h3>
            <p className="text-[10px] font-bold text-blue-500 mt-0.5">All actions mapped to identity</p>
          </div>
          <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center">
            <User className="w-6 h-6 text-blue-600" />
          </div>
        </div>
      </div>

      {/* QUICK JOB NUMBER LIFECYCLE SEARCH PROMPT BAR */}
      <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white p-5 md:p-6 rounded-3xl shadow-lg border border-blue-800/40">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm md:text-base font-black">Search Job Number for Complete Beginning-to-End Lifecycle</h2>
            </div>
            <p className="text-slate-300 text-xs">
              Illustrates every event that happened to this job from origination, approvals, allocations, reschedules, to current state or deletion.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Enter Job # (e.g. 4029, WH-102)..."
                value={jobLifecycleSearchInput}
                onChange={(e) => setJobLifecycleSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && jobLifecycleSearchInput.trim()) {
                    handleOpenJobLifecycle(jobLifecycleSearchInput.trim());
                  }
                }}
                className="w-full pl-10 pr-3 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-xs font-bold text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent"
              />
            </div>
            <button
              onClick={() => {
                if (jobLifecycleSearchInput.trim()) {
                  handleOpenJobLifecycle(jobLifecycleSearchInput.trim());
                }
              }}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md shrink-0 flex items-center gap-1.5"
            >
              Illustrate Lifecycle <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Quick Job Number Suggestions Chips */}
        {recentJobNumbers.length > 0 && (
          <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-800/80 flex-wrap text-xs">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Quick Jump:</span>
            {recentJobNumbers.map(jn => (
              <button
                key={jn}
                onClick={() => handleOpenJobLifecycle(jn)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
                  selectedJobNo.toLowerCase() === jn.toLowerCase() && viewMode === 'JOB_LIFECYCLE'
                    ? 'bg-blue-500 text-white shadow-sm ring-1 ring-blue-300'
                    : 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/80'
                }`}
              >
                #{jn}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODE 1: ILLUSTRATIVE JOB LIFECYCLE (BEGINNING TO END)                     */}
      {/* ========================================================================= */}
      {viewMode === 'JOB_LIFECYCLE' && (
        <div className="space-y-6 animate-in fade-in zoom-in-95 duration-200">
          {/* Header Bar with Job Meta */}
          <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
              <div className="space-y-1.5">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="px-3.5 py-1.5 bg-blue-600 text-white font-mono font-black text-sm md:text-base rounded-xl shadow-sm">
                    Job #{selectedJobNo}
                  </span>
                  {jobLifecycleData?.isDeleted ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-100 text-rose-800 border border-rose-300 rounded-xl text-xs font-black uppercase">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> Record Deleted / In Recovery Archive
                    </span>
                  ) : jobLifecycleData?.activeJob ? (
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black uppercase border ${
                      jobLifecycleData.activeJob.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : jobLifecycleData.activeJob.status === 'COMPLETED'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Status: {jobLifecycleData.activeJob.status}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold">
                      Tracking Events in Log
                    </span>
                  )}
                  {jobLifecycleData?.activeJob?.is_locked && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-xl text-xs font-bold">
                      <Lock className="w-3 h-3" /> Locked
                    </span>
                  )}
                </div>

                <h2 className="text-xl md:text-2xl font-black text-slate-900 mt-1">
                  Illustrative Job Lifecycle & Operational Journey
                </h2>
                <p className="text-xs text-slate-500 font-medium">
                  Complete sequential audit trail showing what happened from the beginning (origination) to the end.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 transition-all"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Lifecycle
                </button>
                <button
                  onClick={() => setViewMode('AUDIT_TRAIL')}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all"
                >
                  View All Logs
                </button>
              </div>
            </div>

            {/* Job Summary Quick Stats Banner */}
            {jobLifecycleData?.activeJob && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block">Shipper / Client</span>
                  <span className="font-extrabold text-slate-900 truncate block mt-0.5">
                    {jobLifecycleData.activeJob.shipper_name || 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block">Scheduled Date</span>
                  <span className="font-extrabold text-slate-900 block mt-0.5">
                    {jobLifecycleData.activeJob.job_date || 'N/A'} ({jobLifecycleData.activeJob.duration || 1} day)
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block">Volume & Priority</span>
                  <span className="font-extrabold text-slate-900 block mt-0.5">
                    {jobLifecycleData.activeJob.volume_cbm ?? 0} CBM • {jobLifecycleData.activeJob.priority || 'Normal'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block">Assigned Fleet & TL</span>
                  <span className="font-extrabold text-slate-900 block mt-0.5 truncate">
                    TL: {jobLifecycleData.activeJob.team_leader || 'None'} • {jobLifecycleData.activeJob.vehicles?.join(', ') || 'No vehicle'}
                  </span>
                </div>
              </div>
            )}

            {/* If the job was deleted, show a prominent restore card right here! */}
            {jobLifecycleData?.isDeleted && onRestoreItem && (
              <div className="bg-rose-50 border-2 border-rose-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-rose-600" />
                    <h3 className="font-black text-rose-900 text-sm md:text-base">This job was deleted from active schedule</h3>
                  </div>
                  <p className="text-xs text-rose-700">
                    A full snapshot of this job is safely preserved in the audit backup archive and can be restored back to live operations with 1 click.
                  </p>
                </div>

                <button
                  onClick={() => {
                    const deleteLog = jobLifecycleData.logs.slice().reverse().find(l => l.action_type === 'DELETE' && l.previous_data);
                    if (deleteLog) {
                      if (confirm(`Restore job #${selectedJobNo} back to active schedule?`)) {
                        onRestoreItem(deleteLog);
                      }
                    } else if (jobLifecycleData.archivedRecord) {
                      // Synthesize pseudo-log for restore
                      onRestoreItem({
                        id: `RESTORE-${Date.now()}`,
                        timestamp: Date.now(),
                        user_id: currentUser.id,
                        user_name: currentUser.name,
                        action_type: 'DELETE',
                        entity_type: 'Job Schedule',
                        entity_id: selectedJobNo,
                        details: 'Restoring from archive snapshot',
                        previous_data: jobLifecycleData.archivedRecord
                      });
                    } else {
                      alert("No previous snapshot data found to restore this job.");
                    }
                  }}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md flex items-center justify-center gap-2 shrink-0"
                >
                  <RotateCcw className="w-4 h-4" /> Restore This Deleted Job
                </button>
              </div>
            )}

            {/* SEQUENTIAL ILLUSTRATIVE STEP-BY-STEP LIFECYCLE TIMELINE */}
            <div className="space-y-6 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">
                  Chronological Milestones (From Inception to Latest State)
                </h3>
                <span className="text-xs font-bold text-slate-500">
                  {jobLifecycleData?.logs.length || 0} Recorded Events
                </span>
              </div>

              {(!jobLifecycleData || jobLifecycleData.logs.length === 0) ? (
                <div className="text-center py-12 p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                  <div className="w-12 h-12 bg-slate-200 rounded-xl flex items-center justify-center mx-auto text-slate-500">
                    <History className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-800">No audit log history found for Job #{selectedJobNo}</h4>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Try checking the Job Number spelling or enter a different job from the quick jump list above.
                  </p>
                </div>
              ) : (
                <div className="relative pl-6 md:pl-8 border-l-2 border-blue-200 space-y-8">
                  {jobLifecycleData.logs.map((logItem, index) => {
                    const isFirst = index === 0;
                    const isLast = index === jobLifecycleData.logs.length - 1;
                    const logDt = new Date(logItem.timestamp);
                    const formattedDate = logDt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
                    const formattedTime = logDt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                    const parsed = parseImpactAndReason(logItem);
                    const isDeletion = logItem.action_type === 'DELETE';

                    return (
                      <div key={logItem.id} className="relative group">
                        {/* Step Marker on Timeline Line */}
                        <div className={`absolute -left-[35px] md:-left-[43px] top-1.5 w-6 h-6 rounded-full border-2 bg-white flex items-center justify-center shadow-sm ${
                          isDeletion 
                            ? 'border-rose-600 text-rose-600 bg-rose-50' 
                            : isFirst 
                            ? 'border-emerald-600 text-emerald-600 bg-emerald-50' 
                            : isLast
                            ? 'border-blue-600 text-blue-600 bg-blue-50'
                            : 'border-slate-400 text-slate-600'
                        }`}>
                          <span className="text-[9px] font-black">{index + 1}</span>
                        </div>

                        {/* Milestone Card */}
                        <div className={`p-5 md:p-6 rounded-2xl border transition-all ${
                          isDeletion
                            ? 'bg-rose-50/40 border-rose-200'
                            : isFirst
                            ? 'bg-emerald-50/30 border-emerald-200'
                            : isLast
                            ? 'bg-blue-50/20 border-blue-200 shadow-sm'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}>
                          {/* Step Header */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-slate-900 text-white font-mono">
                                STEP {String(index + 1).padStart(2, '0')} {isFirst ? '• BEGINNING (ORIGINATION)' : isLast ? '• LATEST MILESTONE' : ''}
                              </span>
                              {getActionBadge(logItem.action_type)}
                            </div>

                            <span className="text-xs font-mono font-bold text-slate-500 flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {formattedDate} • {formattedTime}
                            </span>
                          </div>

                          {/* EXACT FORMAT: USER - Descriptive user what he done - DATE - What affected (Reasons) */}
                          <div className="space-y-3">
                            {/* USER & ACTION BLOCK */}
                            <div className="flex items-start gap-3">
                              <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0 mt-0.5">
                                <User className="w-4 h-4" />
                              </div>
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-black text-slate-900 text-xs md:text-sm">
                                    {logItem.user_name}
                                  </span>
                                  {logItem.user_role && (
                                    <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md border border-slate-200">
                                      {logItem.user_role}
                                    </span>
                                  )}
                                  <span className="text-slate-300 font-light">•</span>
                                  <span className="text-xs font-bold text-slate-500">
                                    {logItem.entity_type} #{logItem.entity_id}
                                  </span>
                                </div>
                                <p className="text-xs md:text-sm font-bold text-slate-800 leading-relaxed">
                                  {parsed.userActionDescription}
                                </p>
                              </div>
                            </div>

                            {/* WHAT AFFECTED & REASONS CONTAINER */}
                            <div className="bg-slate-50/80 rounded-xl p-3.5 border border-slate-200/80 space-y-2 text-xs">
                              <div className="flex items-start gap-2">
                                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 w-28">
                                  What Affected:
                                </span>
                                <div className="flex-1 font-bold text-slate-800">
                                  {parsed.affectedSummary}
                                </div>
                              </div>

                              <div className="flex items-start gap-2">
                                <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 shrink-0 w-28">
                                  Reason / Impact:
                                </span>
                                <div className="flex-1 font-bold text-blue-900">
                                  {parsed.reasonText}
                                </div>
                              </div>

                              {/* Concrete Field Diffs if Available */}
                              {parsed.diffItems.length > 0 && (
                                <div className="pt-2 mt-2 border-t border-slate-200/60 flex flex-wrap gap-2">
                                  {parsed.diffItems.map((diff, dIdx) => (
                                    <div key={dIdx} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-mono">
                                      <span className="font-bold text-slate-600">{diff.label}:</span>
                                      <span className="text-rose-600 line-through">{diff.from}</span>
                                      <ArrowRight className="w-3 h-3 text-slate-400" />
                                      <span className="font-bold text-emerald-600">{diff.to}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Option to inspect raw JSON payload */}
                            <div className="flex items-center justify-end pt-1">
                              <button
                                onClick={() => setInspectingLog(logItem)}
                                className="text-[11px] font-bold text-slate-400 hover:text-blue-600 flex items-center gap-1 transition-colors"
                              >
                                <Eye className="w-3 h-3" /> View Raw Snapshot
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE 2: CENTRALIZED AUDIT TRAIL (ALL SYSTEM OPERATIONS)                   */}
      {/* ========================================================================= */}
      {viewMode === 'AUDIT_TRAIL' && (
        <div className="space-y-6">
          {/* Filter Control Bar */}
          <div className="bg-white p-5 md:p-6 rounded-3xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
              {/* Search Box */}
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by Job ID, Shipper Name, User, Action, or Reasons..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                />
                {searchQuery && (
                  <button 
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Quick Date Presets */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto">
                {(['ALL', 'TODAY', 'YESTERDAY', 'WEEK', 'MONTH'] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => handleSetPreset(p)}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                      datePreset === p 
                        ? 'bg-white text-slate-900 shadow-sm' 
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {p === 'ALL' ? 'All Time' : p === 'TODAY' ? 'Today' : p === 'YESTERDAY' ? 'Yesterday' : p === 'WEEK' ? 'Last 7 Days' : 'This Month'}
                  </button>
                ))}
              </div>
            </div>

            {/* Dropdown Filters & Custom Date Range */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              {/* Filter by User */}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <User className="w-3 h-3 text-slate-400" /> Filter by User
                </label>
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="ALL">All Users ({userOptions.length}) - Centralized System View</option>
                  {userOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.subtitle})
                    </option>
                  ))}
                </select>
              </div>

              {/* Filter by Action */}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Filter className="w-3 h-3 text-slate-400" /> Action Type
                </label>
                <select
                  value={selectedActionType}
                  onChange={(e) => setSelectedActionType(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="ALL">All Actions</option>
                  <option value="CREATE">Creation (New Records)</option>
                  <option value="UPDATE">Edits & Updates</option>
                  <option value="ALLOCATE">Crew & Fleet Allocation</option>
                  <option value="DELETE">Deletions</option>
                  <option value="LOCK_UNLOCK">Schedule Locking / Unlocking</option>
                  <option value="APPROVE_REJECT">Approvals & Rejections</option>
                  <option value="RESTORE">Restorations</option>
                </select>
              </div>

              {/* Filter by Entity / Module */}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Layers className="w-3 h-3 text-slate-400" /> Target Module
                </label>
                <select
                  value={selectedEntityType}
                  onChange={(e) => setSelectedEntityType(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="ALL">All Application Modules</option>
                  <option value="Job Schedule">Job Schedule</option>
                  <option value="Warehouse Activity">Warehouse Activity</option>
                  <option value="Warehouse Checklist">Warehouse Inspection / Checklist</option>
                  <option value="Groupage Tracker">Groupage Tracker</option>
                  <option value="Survey Tracker">Survey Tracker</option>
                  <option value="Fleet & Crew">Fleet & Crew</option>
                  <option value="Transporter">Transporter & Freight</option>
                  <option value="Digital Packing List">Digital Packing List</option>
                  <option value="Inventory">Inventory & Materials</option>
                  <option value="Vendor">Outsource Vendors</option>
                  <option value="Import Clearance">Import Clearance</option>
                  <option value="User Access">User Accounts & Access</option>
                  <option value="Capacity Settings">Capacity & Alert Settings</option>
                </select>
              </div>

              {/* Custom Date Range Picker */}
              <div className="space-y-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-slate-400" /> Date Window (From - To)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setDatePreset('ALL');
                    }}
                    className="w-1/2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <span className="text-slate-400 font-bold text-xs">-</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setDatePreset('ALL');
                    }}
                    className="w-1/2 p-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Activity Log List */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-slate-700">Audit Trail Operations</span>
                <span className="text-xs font-extrabold px-2.5 py-0.5 bg-blue-100 text-blue-700 rounded-full">
                  Showing {filteredLogs.length} of {logs.length}
                </span>
              </div>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden sm:inline">
                Click any job entry to illustrate its beginning-to-end journey
              </span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="text-center py-20 p-6 space-y-3">
                <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400">
                  <History className="w-8 h-8" />
                </div>
                <h3 className="text-base font-bold text-slate-800">No activity events match your filter criteria</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Try adjusting the date range, selecting a different user, or clearing search filters.
                </p>
                <button
                  onClick={() => {
                    setSelectedUserId('ALL');
                    setSelectedActionType('ALL');
                    setSelectedEntityType('ALL');
                    setSearchQuery('');
                    handleSetPreset('ALL');
                  }}
                  className="px-4 py-2 bg-slate-900 text-white font-bold text-xs rounded-xl hover:bg-slate-800 transition-all mt-2"
                >
                  Reset All Filters
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((log) => {
                  const dt = new Date(log.timestamp);
                  const formattedDate = dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
                  const formattedTime = dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                  const parsed = parseImpactAndReason(log);
                  const isJobRelated = log.entity_type === 'Job Schedule' || log.entity_type === 'Warehouse Activity';
                  const isDeletion = log.action_type === 'DELETE';

                  return (
                    <div
                      key={log.id}
                      className="p-5 md:p-6 hover:bg-slate-50/80 transition-all space-y-3"
                    >
                      {/* Top Bar: USER & DATE */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        {/* USER BLOCK */}
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 font-bold shrink-0">
                            <User className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-slate-900 text-sm">
                                {log.user_name}
                              </span>
                              {log.user_role && (
                                <span className="text-[9px] font-black uppercase px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md border border-slate-200">
                                  {log.user_role}
                                </span>
                              )}
                              <span className="text-slate-300 font-light">•</span>
                              <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
                                {log.entity_type}
                              </span>
                              {log.entity_id && (
                                <span className="text-xs font-mono font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200">
                                  #{log.entity_id}
                                </span>
                              )}
                              {log.entity_title && (
                                <span className="text-xs font-extrabold text-slate-800 truncate max-w-xs">
                                  {log.entity_title}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* DATE BLOCK */}
                        <div className="flex items-center gap-2 self-start sm:self-center">
                          <span className="text-xs font-mono font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            {formattedDate} • {formattedTime}
                          </span>
                        </div>
                      </div>

                      {/* MIDDLE: DESCRIPTIVE ACTION TAKEN (WHAT HE DONE ON THE SYSTEM) */}
                      <div className="flex items-start gap-3 pl-1">
                        <div className="shrink-0 mt-0.5">
                          {getActionBadge(log.action_type)}
                        </div>
                        <p className="text-xs md:text-sm font-black text-slate-900 leading-relaxed">
                          {parsed.userActionDescription}
                        </p>
                      </div>

                      {/* BOTTOM: WHAT AFFECTED ON THESE CHANGES HAPPEN (REASONS) */}
                      <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/90 space-y-2 text-xs">
                        <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 sm:w-32">
                            What Affected:
                          </span>
                          <span className="font-extrabold text-slate-800">
                            {parsed.affectedSummary}
                          </span>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                          <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 shrink-0 sm:w-32">
                            Reason / Impact:
                          </span>
                          <span className="font-extrabold text-blue-900">
                            {parsed.reasonText}
                          </span>
                        </div>

                        {/* Diffs pills */}
                        {parsed.diffItems.length > 0 && (
                          <div className="pt-2 mt-2 border-t border-slate-200/70 flex flex-wrap gap-2">
                            {parsed.diffItems.map((diff, dIdx) => (
                              <div key={dIdx} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-mono shadow-xs">
                                <span className="font-bold text-slate-600">{diff.label}:</span>
                                <span className="text-rose-600 line-through">{diff.from}</span>
                                <ArrowRight className="w-3 h-3 text-slate-400" />
                                <span className="font-bold text-emerald-600">{diff.to}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* CARD FOOTER ACTIONS */}
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-2">
                          {isJobRelated && log.entity_id && (
                            <button
                              onClick={() => handleOpenJobLifecycle(log.entity_id)}
                              className="px-3 py-1.5 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white rounded-xl text-[11px] font-black tracking-wider transition-all flex items-center gap-1.5 border border-blue-200 hover:border-blue-600 shadow-xs"
                            >
                              <Sparkles className="w-3 h-3 text-amber-500" />
                              Illustrate Job Lifecycle (Beginning to End) <ArrowRight className="w-3 h-3" />
                            </button>
                          )}

                          {isDeletion && log.previous_data && onRestoreItem && (
                            <button
                              onClick={() => {
                                if (confirm(`Are you sure you want to restore "${log.entity_title || log.entity_id}"?`)) {
                                  onRestoreItem(log);
                                }
                              }}
                              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-xl text-[11px] font-black tracking-wider transition-all flex items-center gap-1.5 border border-rose-200 hover:border-rose-600 shadow-xs"
                            >
                              <RotateCcw className="w-3 h-3" /> Restore Deleted Record
                            </button>
                          )}
                        </div>

                        <button
                          onClick={() => setInspectingLog(log)}
                          className="text-[11px] font-bold text-slate-400 hover:text-slate-700 flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3 h-3" /> Raw Snapshot
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* RAW AUDIT PAYLOAD MODAL (FOR DEEP INSPECTION) */}
      {inspectingLog && (
        <div className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[90vh] shadow-2xl flex flex-col overflow-hidden border border-slate-100">
            <div className="p-6 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-lg font-black">Audit Payload Snapshot</h3>
                <p className="text-slate-400 text-xs font-bold mt-1">
                  Log ID: {inspectingLog.id} • Entity: #{inspectingLog.entity_id}
                </p>
              </div>
              <button
                onClick={() => setInspectingLog(null)}
                className="p-2 hover:bg-slate-800 rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs font-mono">
              <div>
                <span className="font-bold text-slate-700 block mb-1">Details:</span>
                <p className="p-3 bg-slate-100 rounded-xl font-sans text-xs text-slate-800">{inspectingLog.details}</p>
              </div>
              {inspectingLog.previous_data && (
                <div>
                  <span className="font-bold text-rose-700 block mb-1">Previous Snapshot Data:</span>
                  <pre className="p-4 bg-slate-950 text-emerald-400 rounded-2xl overflow-x-auto text-[11px]">
                    {JSON.stringify(inspectingLog.previous_data, null, 2)}
                  </pre>
                </div>
              )}
              {inspectingLog.new_data && (
                <div>
                  <span className="font-bold text-emerald-700 block mb-1">New Snapshot Data:</span>
                  <pre className="p-4 bg-slate-950 text-blue-300 rounded-2xl overflow-x-auto text-[11px]">
                    {JSON.stringify(inspectingLog.new_data, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setInspectingLog(null)}
                className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
