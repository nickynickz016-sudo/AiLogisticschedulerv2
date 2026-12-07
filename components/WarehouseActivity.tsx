
import React, { useState, useEffect } from 'react';
import { getUAEToday, getCleanJobNo, normalizeResourceName, normalizeResourceKey, resourceNamesMatch } from '../utils';
import { Job, JobStatus, UserProfile, Personnel, Vehicle, UserRole, SystemSettings, BranchCode, getBranchDetails } from '../types';
import { Plus, X, Box, User, Clock, AlertCircle, Info, Calendar, RefreshCw, ChevronLeft, ChevronRight, Activity, LayoutList, CalendarDays, Edit2, Truck, Users, ArrowRight, FileDown, Sliders, Calculator, Search } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface WarehouseActivityProps {
  jobs: Job[];
  onAddJob: (job: Partial<Job>) => void;
  onEditJob: (job: Job, oldId?: string) => void;
  onDeleteJob: (jobId: string) => void;
  currentUser: UserProfile;
  personnel?: Personnel[];
  vehicles?: Vehicle[];
  users?: UserProfile[];
  settings?: SystemSettings;
  onSetWarehouseLimit?: (date: string, limit: number) => void;
  onOpenCosting?: (jobId: string) => void;
  activeBranch?: BranchCode;
}

// Helper to get UAE date string YYYY-MM-DD
const getLocalToday = () => getUAEToday();

export const WarehouseActivity: React.FC<WarehouseActivityProps> = ({ 
  jobs, 
  onAddJob, 
  onEditJob, 
  onDeleteJob, 
  currentUser, 
  personnel = [], 
  vehicles = [], 
  users = [],
  settings,
  onSetWarehouseLimit,
  onOpenCosting,
  activeBranch = 'UAE'
}) => {
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [originalId, setOriginalId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState(getLocalToday());
  const [viewMode, setViewMode] = useState<'day' | 'month'>('day');
  
  const [newActivity, setNewActivity] = useState({
    id: 'WH-', 
    shipper_name: '',
    job_date: selectedDate,
    activity_name: '',
    description: '',
    team_leader: '',
    writer_crew: [] as string[],
    vehicles: [] as string[]
  });

  const [crewSearch, setCrewSearch] = useState('');

  // Deduplicated, sorted pools that include ALL staff (matching role first, cross-role badged) so nobody is hidden
  const teamLeaders = (() => {
    const map = new Map<string, Personnel>();
    for (const p of personnel || []) {
      const cleanName = normalizeResourceName(p.name);
      const key = normalizeResourceKey(cleanName);
      if (!key) continue;
      const cleanType = normalizeResourceName(p.type) || 'Writer Crew';
      const existing = map.get(key);
      if (!existing || (cleanType === 'Team Leader' && normalizeResourceName(existing.type) !== 'Team Leader')) {
        map.set(key, { ...p, name: cleanName, type: cleanType as Personnel['type'] });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aIsTL = a.type === 'Team Leader' ? 0 : 1;
      const bIsTL = b.type === 'Team Leader' ? 0 : 1;
      if (aIsTL !== bIsTL) return aIsTL - bIsTL;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  })();

  const availableCrew = (() => {
    const map = new Map<string, Personnel>();
    for (const p of personnel || []) {
      const cleanName = normalizeResourceName(p.name);
      const key = normalizeResourceKey(cleanName);
      if (!key) continue;
      const cleanType = normalizeResourceName(p.type) || 'Writer Crew';
      const existing = map.get(key);
      if (!existing || (cleanType !== 'Team Leader' && normalizeResourceName(existing.type) === 'Team Leader')) {
        map.set(key, { ...p, name: cleanName, type: cleanType as Personnel['type'] });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aIsTL = a.type === 'Team Leader' ? 1 : 0;
      const bIsTL = b.type === 'Team Leader' ? 1 : 0;
      if (aIsTL !== bIsTL) return aIsTL - bIsTL;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  })();

  const filteredAvailableCrew = crewSearch.trim()
    ? availableCrew.filter(c => c.name.toLowerCase().includes(crewSearch.trim().toLowerCase()))
    : availableCrew;

  const dedupedVehicles = (() => {
    const map = new Map<string, Vehicle>();
    for (const v of vehicles || []) {
      const cleanName = normalizeResourceName(v.name);
      const key = normalizeResourceKey(cleanName);
      if (!key || map.has(key)) continue;
      map.set(key, { ...v, name: cleanName });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  })();

  useEffect(() => {
      if (!isEditing && !showModal) {
        setNewActivity(prev => ({ ...prev, job_date: selectedDate }));
      }
  }, [selectedDate, isEditing, showModal]);

  // Capacity calculation
  const isHoliday = settings?.holidays?.includes(selectedDate);
  const dateWhLimit = settings?.warehouse_daily_job_limits?.[selectedDate];
  const defaultWhCapacity = settings?.warehouse_default_capacity ?? 10;
  const rawWhCapacity = dateWhLimit !== undefined ? dateWhLimit : defaultWhCapacity;
  // Warehouse area capacity maximum 10 jobs/day, lowest adjustable to 5 jobs/day (0 if holiday)
  const whCapacity = isHoliday ? 0 : Math.min(10, Math.max(5, rawWhCapacity));

  const dailyActivities = jobs.filter(j => j.is_warehouse_activity && j.job_date === selectedDate);
  const slotsRemaining = isHoliday ? 0 : Math.max(0, whCapacity - dailyActivities.length);

  const isOpsAdmin = currentUser.role === UserRole.SEMI_ADMIN || currentUser.employee_id === 'OPS-ADMIN-01' || currentUser.employee_id === 'OPS-ADMIN-02' || currentUser.name.toLowerCase().includes('karthik') || currentUser.name.toLowerCase().includes('reena');
  const canManageWarehouse = currentUser.role === UserRole.ADMIN || isOpsAdmin;

  const handleDownloadPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    const branchDetails = getBranchDetails(activeBranch || 'UAE');
    
    // Add title
    doc.setFontSize(16);
    doc.setTextColor(30, 41, 59);
    doc.setFont('helvetica', 'bold');
    doc.text(`Warehouse Activity Report - ${branchDetails.name} Hub`, 14, 18);
    
    // Branch address & coordinates
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`${branchDetails.legal_name} • ${branchDetails.address}`, 14, 24);
    doc.text(`Tel: ${branchDetails.tel} • Email: ${branchDetails.email} • Date: ${selectedDate} • Generated: ${new Date().toLocaleString()}`, 14, 29);

    // Prepare table data
    const tableData = dailyActivities.map(activity => {
        const requester = users ? users.find(u => u.employee_id === activity.requester_id) : null;
        
        const allVehicles: string[] = activity.vehicles && activity.vehicles.length > 0
          ? activity.vehicles
          : (activity.vehicle ? activity.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);
        
        const buses = allVehicles.filter(v => /bus/i.test(v));
        const trucks = allVehicles.filter(v => !/bus/i.test(v));

        const crewAssigned = activity.writer_crew && activity.writer_crew.length > 0 ? activity.writer_crew.join(', ') : '-';
        const busAssigned = buses.length > 0 ? buses.join(', ') : '-';
        const truckAssigned = trucks.length > 0 ? trucks.join(', ') : '-';

        return [
            getCleanJobNo(activity.id),
            activity.job_date,
            activity.shipper_name,
            activity.activity_name || '-',
            activity.team_leader || '-',
            crewAssigned,
            busAssigned,
            truckAssigned,
            requester ? requester.name : activity.requester_id,
            activity.status
        ];
    });

    // Add table
    autoTable(doc, {
        head: [['Unit ID', 'Date', 'Shipper', 'Activity', 'Team Leader', 'Crew Assigned', 'Bus Assigned', 'Truck Assigned', 'Requested By', 'Status']],
        body: tableData,
        startY: 34,
        styles: { fontSize: 8 },
        headStyles: { fillColor: [37, 99, 235] },
        didDrawPage: (data: any) => {
          const pageHeight = doc.internal.pageSize.getHeight();
          doc.setFontSize(7.5);
          doc.setTextColor(140);
          doc.text(`Writer Relocations (${branchDetails.name} Hub) • ${branchDetails.address} • Page ${data.pageNumber}`, 14, pageHeight - 8);
        }
    });

    doc.save(`warehouse-activity-${activeBranch || 'UAE'}-${selectedDate}.pdf`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    const cleanVehicles = Array.from(new Set(newActivity.vehicles.map(normalizeResourceName).filter(Boolean)));
    const cleanCrew = Array.from(new Set(newActivity.writer_crew.map(normalizeResourceName).filter(Boolean)));
    const payload = {
        shipper_name: newActivity.shipper_name,
        activity_name: newActivity.activity_name,
        job_date: newActivity.job_date,
        description: newActivity.description,
        team_leader: normalizeResourceName(newActivity.team_leader),
        writer_crew: cleanCrew,
        vehicles: cleanVehicles,
        vehicle: cleanVehicles.join(', ')
    };

    if (isEditing && originalId) {
        const originalJob = jobs.find(j => j.id === originalId);
        if (originalJob) {
            onEditJob({
                ...originalJob,
                ...payload,
                id: newActivity.id,
                title: newActivity.id
            }, originalId);
        }
    } else {
        onAddJob({
          ...payload,
          id: newActivity.id,
          title: newActivity.id,
          is_warehouse_activity: true,
          loading_type: 'Local Storage',
          priority: 'MEDIUM',
          special_requests: {
            handyman: false, manpower: false, overtime: false,
            documents: false, packingList: false, crateCertificate: false, walkThrough: false
          }
        });
    }
    setShowModal(false);
    resetForm();
  };

  const resetForm = () => {
    setNewActivity({ 
        id: 'WH-', 
        shipper_name: '', 
        job_date: selectedDate, 
        activity_name: '', 
        description: '',
        team_leader: '',
        writer_crew: [],
        vehicles: []
    });
    setIsEditing(false);
    setOriginalId(null);
    setCrewSearch('');
  };

  const openAddModal = () => {
    resetForm();
    setIsEditing(false);
    setShowModal(true);
  };

  const openEditModal = (activity: Job) => {
    setOriginalId(activity.id);
    setNewActivity({
        id: getCleanJobNo(activity.id),
        shipper_name: activity.shipper_name,
        job_date: activity.job_date,
        activity_name: activity.activity_name || '',
        description: activity.description || '',
        team_leader: normalizeResourceName(activity.team_leader),
        writer_crew: Array.from(new Set((activity.writer_crew || []).map(normalizeResourceName).filter(Boolean))),
        vehicles: Array.from(new Set((activity.vehicles || []).map(normalizeResourceName).filter(Boolean)))
    });
    setIsEditing(true);
    setShowModal(true);
  };

  const generateUniqueId = () => {
    const random = Math.floor(1000 + Math.random() * 9000);
    const suffix = new Date().getFullYear().toString().slice(-2);
    setNewActivity(prev => ({ ...prev, id: `WH-${random}-${suffix}` }));
  };

  const handlePrevDate = () => {
    const date = new Date(selectedDate);
    if (viewMode === 'month') {
        date.setMonth(date.getMonth() - 1);
    } else {
        date.setDate(date.getDate() - 1);
    }
    setSelectedDate(date.toISOString().split('T')[0]);
  };

  const handleNextDate = () => {
    const date = new Date(selectedDate);
    if (viewMode === 'month') {
        date.setMonth(date.getMonth() + 1);
    } else {
        date.setDate(date.getDate() + 1);
    }
    setSelectedDate(date.toISOString().split('T')[0]);
  };

  const toggleCrew = (name: string) => {
    const cleanName = normalizeResourceName(name);
    setNewActivity(prev => {
        const exists = prev.writer_crew.some(c => resourceNamesMatch(c, cleanName));
        if (exists) return { ...prev, writer_crew: prev.writer_crew.filter(c => !resourceNamesMatch(c, cleanName)) };
        return { ...prev, writer_crew: [...prev.writer_crew, cleanName] };
    });
  };

  const renderMonthView = () => {
    // Parse selectedDate manually to ensure local date construction
    const [sY, sM, sD] = selectedDate.split('-').map(Number);
    const dateObj = new Date(sY, sM - 1, sD);
    
    const year = dateObj.getFullYear();
    const month = dateObj.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startDayOfWeek = new Date(year, month, 1).getDay(); // 0 = Sunday

    const days = [];
    for (let i = 0; i < startDayOfWeek; i++) days.push(null);
    for (let i = 1; i <= daysInMonth; i++) days.push(new Date(year, month, i));

    return (
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50">
               <h3 className="text-lg font-bold text-slate-800 uppercase tracking-widest flex items-center gap-2">
                 <CalendarDays className="w-5 h-5 text-blue-600" />
                 {dateObj.toLocaleString('default', { month: 'long', year: 'numeric' })}
               </h3>
               <div className="flex gap-2">
                  <button onClick={handlePrevDate} className="p-2 hover:bg-white rounded-xl transition-colors border border-transparent hover:border-slate-200"><ChevronLeft className="w-5 h-5 text-slate-500" /></button>
                  <button onClick={handleNextDate} className="p-2 hover:bg-white rounded-xl transition-colors border border-transparent hover:border-slate-200"><ChevronRight className="w-5 h-5 text-slate-500" /></button>
               </div>
            </div>
            <div className="grid grid-cols-7 text-center bg-slate-100 border-b border-slate-200">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
                    <div key={d} className="py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{d}</div>
                ))}
            </div>
            <div className="grid grid-cols-7 auto-rows-fr bg-slate-50 gap-px border-b border-slate-200">
                {days.map((date, idx) => {
                    if (!date) return <div key={idx} className="bg-white min-h-[120px]"></div>;
                    
                    // Construct local date string manually
                    const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                    const isToday = dateStr === getLocalToday();
                    const acts = jobs.filter(j => j.is_warehouse_activity && j.job_date === dateStr);
                    
                    return (
                        <div 
                            key={idx} 
                            onClick={() => { setSelectedDate(dateStr); setViewMode('day'); }}
                            className={`min-h-[120px] p-2 bg-white hover:bg-blue-50 transition-colors cursor-pointer relative group ${isToday ? 'bg-blue-50/30' : ''}`}
                        >
                            <span className={`text-xs font-bold ${isToday ? 'text-blue-600' : 'text-slate-400'} block mb-2`}>{date.getDate()}</span>
                            <div className="space-y-1">
                                {acts.slice(0, 3).map(a => (
                                    <div key={a.id} className="text-[9px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded truncate border border-slate-200">
                                        {a.shipper_name}
                                    </div>
                                ))}
                                {acts.length > 3 && (
                                    <div className="text-[9px] font-bold text-blue-500 text-center">+ {acts.length - 3} more</div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
  };

  return (
    <div className="space-y-6 md:space-y-8 animate-in fade-in duration-500">
      <div className="bg-white p-4 md:p-8 rounded-[2rem] shadow-sm border border-slate-200 flex flex-col md:flex-row items-center justify-between gap-6 md:gap-8 overflow-hidden relative">
        <div className="w-full md:w-auto relative z-10">
          <h2 className="text-xl md:text-2xl font-black text-slate-800 tracking-tight flex items-center gap-3 uppercase">
            <Box className="w-6 h-6 md:w-8 md:h-8 text-blue-600" />
            Warehouse Ops
          </h2>
          <p className="text-[10px] md:text-sm text-slate-400 font-bold mt-1 uppercase tracking-widest hidden sm:block">Operation Dock Management</p>
        </div>
        
        <div className="flex flex-wrap items-center justify-center md:justify-end gap-3 md:gap-4 w-full md:w-auto relative z-10">
            <button onClick={handleDownloadPDF} className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-[10px] font-black text-slate-600 hover:text-blue-600 hover:border-blue-200 transition-all uppercase tracking-widest shadow-sm">
                <FileDown className="w-4 h-4 text-blue-600" /> <span className="hidden sm:inline">Export</span> PDF
            </button>
            <div className="flex bg-slate-100 p-1 rounded-xl flex-1 md:flex-none">
                <button onClick={() => setViewMode('day')} className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${viewMode === 'day' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <LayoutList className="w-4 h-4" /> Day
                </button>
                <button onClick={() => setViewMode('month')} className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${viewMode === 'month' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <CalendarDays className="w-4 h-4" /> Month
                </button>
            </div>
            <div className="px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-center md:text-right flex-1 md:flex-none">
                <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest text-center">Booked</p>
                <p className="text-sm font-black text-white leading-none mt-0.5">{dailyActivities.length} / {whCapacity} Jobs</p>
            </div>
            <div className="px-4 py-2 bg-blue-600 border border-blue-500 rounded-xl text-center md:text-right flex-1 md:flex-none">
                <p className="text-[8px] font-black text-blue-100 uppercase tracking-widest text-center">Remaining</p>
                <p className="text-sm font-black text-white leading-none mt-0.5">{slotsRemaining} Slots</p>
            </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 items-start">
        <div className="lg:col-span-1 space-y-6 lg:sticky lg:top-24">
          <div className="bg-white p-5 md:p-6 rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden relative">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 block">Operation Date</label>
            <div className="flex items-center gap-2">
                <button onClick={handlePrevDate} className="p-3 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 transition-all text-slate-500 shadow-sm"><ChevronLeft className="w-5 h-4" /></button>
                <div className="relative flex-1">
                    <div className="flex items-center justify-between w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 cursor-pointer hover:bg-slate-100 transition-all shadow-sm">
                        <div className="flex flex-col text-left">
                            <span className="text-[10px] font-black text-blue-600 uppercase tracking-widest leading-none">
                                {new Date(`${selectedDate}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}
                            </span>
                            <span className="text-[11px] font-black text-slate-700 uppercase tracking-tight mt-0.5">
                                {new Date(`${selectedDate}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}
                            </span>
                        </div>
                        <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                    </div>
                    <input 
                        type="date" 
                        value={selectedDate} 
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="absolute left-0 top-0 w-full h-full opacity-0 cursor-pointer"
                    />
                </div>
                <button onClick={handleNextDate} className="p-3 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 transition-all text-slate-500 shadow-sm"><ChevronRight className="w-5 h-4" /></button>
            </div>
          </div>

          {/* Admin Capacity Setting Widget */}
          {canManageWarehouse && onSetWarehouseLimit && (
            <div className="bg-white p-5 md:p-6 rounded-[2rem] border border-blue-100 shadow-sm relative overflow-hidden">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-blue-600" />
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-widest">Dock Capacity Setting</label>
                </div>
                <span className="text-[9px] font-black text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">Max 10 • Min 5</span>
              </div>
              
              <div className="flex items-center gap-3 mb-3">
                <input 
                  type="number"
                  min="5"
                  max="10"
                  disabled={isHoliday}
                  value={isHoliday ? 0 : whCapacity}
                  onChange={(e) => {
                    const val = parseInt(e.target.value);
                    if (!isNaN(val)) {
                      onSetWarehouseLimit(selectedDate, val);
                    }
                  }}
                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-800 outline-none focus:ring-1 focus:ring-blue-500"
                />
                <span className="text-[10px] font-bold text-slate-400 uppercase whitespace-nowrap">Jobs / Day</span>
              </div>

              {/* Quick preset buttons */}
              <div className="flex gap-2">
                <button 
                  type="button"
                  disabled={isHoliday}
                  onClick={() => onSetWarehouseLimit(selectedDate, 5)}
                  className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase transition-all ${
                    whCapacity === 5 ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  5 (Min)
                </button>
                <button 
                  type="button"
                  disabled={isHoliday}
                  onClick={() => onSetWarehouseLimit(selectedDate, 8)}
                  className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase transition-all ${
                    whCapacity === 8 ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  8
                </button>
                <button 
                  type="button"
                  disabled={isHoliday}
                  onClick={() => onSetWarehouseLimit(selectedDate, 10)}
                  className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase transition-all ${
                    whCapacity === 10 ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  10 (Max)
                </button>
              </div>
            </div>
          )}

          <button 
            disabled={slotsRemaining <= 0}
            onClick={openAddModal}
            className="w-full flex items-center justify-center gap-3 bg-blue-600 text-white p-5 rounded-[2rem] font-black shadow-xl shadow-blue-100 hover:bg-blue-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed group uppercase text-[10px] tracking-widest scale-100 active:scale-95 duration-200"
          >
            <Plus className="w-5 h-5 group-hover:rotate-90 transition-transform" /> Book Slot
          </button>
        </div>

        <div className="lg:col-span-3 space-y-4">
          {viewMode === 'month' ? renderMonthView() : (
              dailyActivities.length === 0 ? (
                <div className="bg-white border-2 border-dashed border-slate-200 rounded-[2.5rem] p-32 flex flex-col items-center justify-center text-center">
                  <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6">
                    <Box className="w-10 h-10 text-slate-200" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-400">No dock bookings for {selectedDate}</h3>
                </div>
              ) : (
                dailyActivities.map((activity, index) => {
                  const requester = users ? users.find(u => u.employee_id === activity.requester_id) : null;
                  return (
                  <div key={activity.id} className="bg-white p-5 md:p-8 rounded-[2rem] border border-slate-200 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-5 md:gap-6 group hover:border-blue-200 transition-all relative overflow-hidden">
                    <div className="flex-1 w-full translate-z-0">
                        <div className="flex items-center gap-3 mb-2">
                          <span className="text-[9px] font-black text-blue-600 uppercase tracking-[0.2em] bg-blue-50 px-2 py-0.5 rounded border border-blue-100">UNIT {getCleanJobNo(activity.id)}</span>
                          {activity.status === JobStatus.PENDING_ADD && (
                             <span className="text-[8px] font-black bg-amber-100 text-amber-700 px-2.5 py-1 rounded-full uppercase border border-amber-200 shadow-sm shadow-amber-50">Pending Add</span>
                          )}
                          {activity.status === JobStatus.PENDING_DELETE && (
                             <span className="text-[8px] font-black bg-rose-100 text-rose-700 px-2.5 py-1 rounded-full uppercase border border-rose-200 shadow-sm shadow-rose-50 animate-pulse">Pending Deletion</span>
                          )}
                        </div>
                        <h4 className="font-black text-lg md:text-xl text-slate-800 tracking-tight uppercase leading-tight">{activity.shipper_name}</h4>
                        <div className="flex flex-wrap items-center gap-2 mt-3">
                            {activity.activity_name && (
                                <div className="flex items-center gap-2 text-[10px] font-black text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100">
                                    <Activity className="w-3.5 h-3.5 text-blue-600" /> {activity.activity_name}
                                </div>
                            )}
                            {activity.team_leader && (
                                <div className="flex items-center gap-1.5 text-[10px] font-black text-slate-600 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-100 shadow-sm shadow-emerald-50">
                                    <User className="w-3.5 h-3.5 text-emerald-600" /> 
                                    <span className="uppercase tracking-tight">TL: {activity.team_leader}</span>
                                </div>
                            )}
                            {activity.vehicles && activity.vehicles.length > 0 && (
                                <div className="flex items-center gap-1.5 text-[10px] font-black text-slate-600 bg-violet-50 px-3 py-1.5 rounded-xl border border-violet-100 shadow-sm shadow-violet-50">
                                    <Truck className="w-3.5 h-3.5 text-violet-600" /> 
                                    <span className="uppercase tracking-tight">{activity.vehicles.join(', ')}</span>
                                </div>
                            )}
                            {activity.writer_crew && activity.writer_crew.length > 0 && (
                                <div className="flex items-center gap-1.5 text-[10px] font-black text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-100 italic">
                                    <Users className="w-3.5 h-3.5 text-slate-400" /> 
                                    <span className="uppercase tracking-tight text-[8px]">{activity.writer_crew.join(', ')}</span>
                                </div>
                            )}
                        </div>
                        <div className="mt-4 pt-4 border-t border-slate-50 flex items-center justify-between">
                            <div className="text-[9px] text-slate-400 font-bold uppercase tracking-[0.1em] flex items-center gap-1.5">
                                <Plus className="w-3 h-3" /> Requested by: {requester ? <span className="text-slate-600">{requester.name}</span> : <span className="text-slate-600">{activity.requester_id}</span>}
                            </div>
                            {activity.last_edited_by && (
                                <div className="hidden sm:block text-[8px] text-slate-300 font-bold uppercase tracking-widest">
                                    Updated: {new Date(activity.last_edited_at || 0).toLocaleDateString()}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 self-end md:self-center bg-slate-50 p-1.5 rounded-xl md:opacity-0 md:group-hover:opacity-100 transition-all border border-slate-100">
                        {onOpenCosting && (
                          <button 
                            onClick={() => onOpenCosting(activity.id)} 
                            title="Open Job Cost Sheet"
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all shadow-xs active:scale-95"
                          >
                            <Calculator className="w-3.5 h-3.5" />
                            <span>Cost Sheet</span>
                          </button>
                        )}
                        <button onClick={() => openEditModal(activity)} title="Edit Activity" className="p-2 hover:bg-white rounded-lg text-slate-400 hover:text-blue-600 transition-all hover:shadow-sm"><Edit2 className="w-4 h-4" /></button>
                        <button onClick={() => onDeleteJob(activity.id)} title="Delete Activity" className="p-2 hover:bg-white rounded-lg text-slate-400 hover:text-rose-600 transition-all hover:shadow-sm"><X className="w-4 h-4" /></button>
                    </div>
                  </div>
                )})
              )
          )}
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-xl shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden flex flex-col max-h-[92vh] my-auto">
            <div className="p-5 sm:p-8 border-b bg-white flex justify-between items-center shrink-0">
              <div>
                <h3 className="text-xl font-bold text-slate-800 uppercase tracking-widest">{isEditing ? 'Edit Reservation' : 'Warehouse Reservation'}</h3>
                <p className="text-sm text-slate-400 font-medium">Booking for {selectedDate}</p>
              </div>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-slate-50 rounded-xl transition-all text-slate-400"><X className="w-6 h-6" /></button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-8 space-y-6 overflow-y-auto custom-scrollbar">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Job No. *</label>
                <div className="relative">
                    <input required type="text" className="w-full px-5 py-3.5 pr-12 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newActivity.id} onChange={e => setNewActivity({...newActivity, id: e.target.value})} placeholder="WH-..." />
                    <button type="button" onClick={generateUniqueId} className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-blue-600 rounded-lg"><RefreshCw className="w-4 h-4" /></button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Shipper Name *</label>
                <input required type="text" className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newActivity.shipper_name} onChange={e => setNewActivity({...newActivity, shipper_name: e.target.value})} placeholder="Shipper Name" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Activity</label>
                <input type="text" className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newActivity.activity_name} onChange={e => setNewActivity({...newActivity, activity_name: e.target.value})} placeholder="Loading / Unloading" />
              </div>
              
              {/* Resources - Only for Admins or OPS-ADMIN-01 */}
              {canManageWarehouse && (
                <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200 space-y-4">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-widest border-b border-slate-200 pb-2">Resources (Optional)</h4>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Team Leader</label>
                            <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none" value={newActivity.team_leader} onChange={e => setNewActivity({...newActivity, team_leader: e.target.value})}>
                                <option value="">Select Leader</option>
                                {teamLeaders.map(p => (
                                  <option key={p.id} value={p.name}>
                                    {p.type === 'Team Leader' ? p.name : `${p.name} (${p.type})`}
                                  </option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Truck</label>
                            <select className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none" value={newActivity.vehicles[0] || ''} onChange={e => setNewActivity({...newActivity, vehicles: e.target.value ? [e.target.value] : []})}>
                                <option value="">Select Vehicle</option>
                                {dedupedVehicles.map(v => <option key={v.id} value={v.name}>{v.name} ({v.plate})</option>)}
                            </select>
                        </div>
                    </div>
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">
                            Crew ({newActivity.writer_crew.length} selected)
                          </label>
                          <div className="relative">
                            <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={crewSearch}
                              onChange={e => setCrewSearch(e.target.value)}
                              placeholder="Search crew..."
                              className="pl-6 pr-2 py-1 text-[10px] font-bold bg-white border border-slate-200 rounded-lg outline-none focus:border-blue-400 w-36"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto custom-scrollbar p-1">
                            {filteredAvailableCrew.map(c => {
                                const isAssigned = newActivity.writer_crew.some(n => resourceNamesMatch(n, c.name));
                                return (
                                <label key={c.id} className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer ${isAssigned ? 'bg-blue-50 border-blue-200' : 'bg-white border-slate-200'}`}>
                                    <input type="checkbox" className="h-3.5 w-3.5 shrink-0" checked={isAssigned} onChange={() => toggleCrew(c.name)} />
                                    <span className="text-[10px] font-bold text-slate-700 truncate">{c.name}</span>
                                    {c.type === 'Team Leader' && (
                                      <span className="ml-auto text-[7.5px] font-black uppercase px-1 rounded bg-indigo-50 text-indigo-600 border border-indigo-200 shrink-0">TL</span>
                                    )}
                                </label>
                                );
                            })}
                            {filteredAvailableCrew.length === 0 && (
                              <p className="col-span-2 text-center text-[10px] text-slate-400 py-3">No matching crew found.</p>
                            )}
                        </div>
                    </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Notes</label>
                <textarea rows={3} className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none resize-none" value={newActivity.description} onChange={e => setNewActivity({...newActivity, description: e.target.value})} placeholder="Details..." />
              </div>

              <div className="pt-6 flex gap-4">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-4 font-bold text-slate-400 hover:text-slate-600 rounded-xl transition-all uppercase text-[10px] tracking-widest">Cancel</button>
                <button type="submit" className="flex-1 py-4 font-bold text-white bg-blue-600 rounded-xl shadow-lg shadow-blue-200 hover:bg-blue-700 transition-all uppercase text-[10px] tracking-widest">{isEditing ? 'Update Slot' : 'Confirm Slot'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
