
import React, { useState, useEffect, useRef } from 'react';
import { getUAEToday, getCleanJobNo, getJobDayNumber, getJobDayLabel as getJobDayLabelFromUtils, normalizeResourceName, normalizeResourceKey, resourceNamesMatch, safeLocalStorage, downloadExcelWorkbook } from '../utils';
import { Job, JobStatus, LoadingType, UserProfile, Personnel, Vehicle, UserRole, ShipmentDetailsType, BranchCode, BRANCHES, Priority } from '../types';
import { Plus, Search, Package, Clock, User, X, Calendar as CalendarIcon, CheckCircle2, Check, Truck, Settings2, Lock, Unlock, Trash2, Users, ChevronLeft, ChevronRight, Maximize, Minimize, Phone, Mail, Briefcase, FileText, AlertCircle, MapPin, RefreshCw, Edit2, Maximize2, Minimize2, Download, Building2, Filter, Loader2, Globe, Tag } from 'lucide-react';
import { JobDetailModal } from './JobDetailModal';
import * as XLSX from 'xlsx';
import { supabase } from '../supabaseClient';

interface ScheduleViewProps {
  jobs: Job[];
  onAddJob: (job: Partial<Job>) => void;
  onEditJob: (job: Job, oldId?: string) => void;
  onDeleteJob: (jobId: string) => void;
  onUpdateAllocation: (
    jobId: string,
    allocation: { team_leader: string, vehicles: string[], writer_crew: string[], truck_qty?: number },
    baseline?: { team_leader: string, vehicles: string[], writer_crew: string[] }
  ) => Promise<boolean | void> | void;
  onToggleLock: (jobId: string) => void;
  onUpdateJobConfirmation?: (jobId: string, isConfirmed: boolean) => void;
  onRefreshResources?: () => Promise<void> | void;
  currentUser: UserProfile;
  personnel: Personnel[];
  vehicles: Vehicle[];
  users: UserProfile[];
  activeBranch?: BranchCode;
  onSelectBranch?: (branch: BranchCode) => void;
  onOpenBranchModal?: () => void;
}

// Generate hours with 30-minute intervals (48 slots)
const HOURS = Array.from({ length: 48 }, (_, i) => {
  const hour = Math.floor(i / 2).toString().padStart(2, '0');
  const minute = i % 2 === 0 ? '00' : '30';
  return `${hour}:${minute}`;
});

const SHIPMENT_TYPES: ShipmentDetailsType[] = ['Local Move', 'Sea FCL', 'AIR', 'AIR LCL', 'SEA LCL', 'Groupage', 'Road'];
const LOADING_TYPES: LoadingType[] = ['Warehouse Removal', 'Direct Loading', 'Storage', 'Local Storage', 'Delivery'];

// Updated country codes with validation rules
const countryCodes = [
  { name: 'Qatar', code: '+974', digits: 8 },
  { name: 'KSA', code: '+966', digits: 9 },
  { name: 'UAE', code: '+971', digits: 9 },
  { name: 'USA', code: '+1', digits: 10 },
  { name: 'UK', code: '+44', digits: 10 },
  { name: 'India', code: '+91', digits: 10 },
];

// Helper to get today's or a wall-clock Date's YYYY-MM-DD string in the active branch hub timezone
const getLocalDateString = (date: Date = new Date(), branch: BranchCode = 'UAE') => {
  const timeZone = branch === 'QATAR' ? 'Asia/Qatar' : branch === 'KSA' ? 'Asia/Riyadh' : 'Asia/Dubai';
  return new Intl.DateTimeFormat('en-CA', { 
    timeZone, 
    year: 'numeric', 
    month: '2-digit', 
    day: '2-digit' 
  }).format(date);
};

// Format an already-resolved calendar Date object as YYYY-MM-DD without shifting timezones
const formatCalendarDate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const ScheduleView: React.FC<ScheduleViewProps> = ({ 
  jobs, onAddJob, onEditJob, onDeleteJob, onUpdateAllocation, onToggleLock, onUpdateJobConfirmation, onRefreshResources, currentUser, personnel, vehicles, users, activeBranch = 'UAE', onSelectBranch, onOpenBranchModal
}) => {
  const [showModal, setShowModal] = useState(false);
  const [isModalExpanded, setIsModalExpanded] = useState(false);
  const [showAllocationModal, setShowAllocationModal] = useState<Job | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);

  // Keep selectedJob in sync with the latest job data in jobs prop,
  // even if the job ID itself is updated (find by clean job number or old id)
  useEffect(() => {
    if (selectedJob) {
      let updated = jobs.find(j => j.id === selectedJob.id);
      if (!updated) {
        const oldCleanNo = getCleanJobNo(selectedJob.id);
        updated = jobs.find(j => getCleanJobNo(j.id) === oldCleanNo);
      }
      if (updated) {
        setSelectedJob(updated);
      } else {
        setSelectedJob(null);
      }
    }
  }, [jobs]);
  const [filter, setFilter] = useState('');
  const [viewMode, setViewMode] = useState<'calendar' | 'list' | 'month'>('list');
  const [currentDate, setCurrentDate] = useState(() => {
    const hubTodayStr = getLocalDateString(new Date(), activeBranch);
    const [y, m, d] = hubTodayStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  });
  
  // UI States for Expansion and Search (separate per section so searching one never hides the other)
  const [expandedSection, setExpandedSection] = useState<'leader' | 'crew' | null>(null);
  const [leaderSearchTerm, setLeaderSearchTerm] = useState('');
  const [crewSearchTerm, setCrewSearchTerm] = useState('');
  const [confirmClearCrew, setConfirmClearCrew] = useState(false);
  const allocationDirtyRef = useRef(false);
  const activeAllocationJobIdRef = useRef<string | null>(null);
  const allocationBaselineRef = useRef<{ team_leader: string; vehicles: string[]; writer_crew: string[] }>({
    team_leader: '',
    vehicles: [],
    writer_crew: []
  });

  // Edit Mode State
  const [isEditingMode, setIsEditingMode] = useState(false);
  const [originalDayDates, setOriginalDayDates] = useState<string[]>([]);
  const [modalError, setModalError] = useState<string | null>(null);

  // Define permissions: Admin OR Semi-Admin Ops (Karthik / Reena / SEMI_ADMIN) can manage schedule details (allocation/locks)
  const isFullAdmin = currentUser.role === UserRole.ADMIN;
  const isOpsAdmin = currentUser.role === UserRole.SEMI_ADMIN || currentUser.employee_id === 'OPS-ADMIN-01' || currentUser.employee_id === 'OPS-ADMIN-02' || currentUser.name.toLowerCase().includes('karthik') || currentUser.name.toLowerCase().includes('reena');
  const canManageSchedule = isFullAdmin || isOpsAdmin;
  const isOps106 = currentUser.employee_id === 'OPS-106';

  const selectedDate = formatCalendarDate(currentDate);

  const [editAllocation, setEditAllocation] = useState<{ team_leader: string, vehicles: string[], writer_crew: string[], truck_qty: number }>({
    team_leader: '',
    vehicles: [],
    writer_crew: [],
    truck_qty: 1
  });
  const [isSavingAllocation, setIsSavingAllocation] = useState(false);

  const today = getLocalDateString(undefined, activeBranch);
  const isStartDatePast = isEditingMode && Boolean(originalDayDates[0] && originalDayDates[0] < today);
  const isStartDateLocked = isStartDatePast && !isFullAdmin;
  const lockedPastDaysCount = isEditingMode && !isFullAdmin
    ? originalDayDates.filter(d => Boolean(d && d < today)).length
    : 0;
  
  const getBranchJobPrefix = (branch?: BranchCode) => {
    return branch === 'KSA' ? 'KSA-' : branch === 'QATAR' ? 'QATAR-' : 'AE-';
  };

  const getBranchPhoneCode = (branch?: BranchCode) => {
    return branch === 'KSA' ? '+966' : branch === 'QATAR' ? '+974' : '+971';
  };

  const defaultJobPrefix = getBranchJobPrefix(activeBranch);
  const defaultPhoneCode = getBranchPhoneCode(activeBranch);
  const defaultPhonePrefix = `${defaultPhoneCode} `;

  const getInitialNewJobState = (branch: BranchCode = activeBranch): Partial<Job> => {
    const jobPrefix = getBranchJobPrefix(branch);
    const phoneCode = getBranchPhoneCode(branch);
    return {
      id: jobPrefix, 
      branch: branch,
      shipper_name: '',
      shipper_phone: `${phoneCode} `,
      client_email: '',
      location: '',
      shipment_details: 'Local Move',
      description: '',
      priority: 'Standard',
      agent_name: '',
      loading_type: 'Warehouse Removal',
      main_category: 'Commercial',
      sub_category: 'Export',
      shuttle: 'No',
      long_carry: 'No',
      truck_qty: 1,
      special_requests: { 
        handyman: false, manpower: false, overtime: false,
        documents: false, packingList: false, crateCertificate: false, walkThrough: false 
      },
      volume_cbm: 0,
      job_time: '08:00',
      job_date: today,
      duration: 1,
      assigned_to: 'Unassigned',
      is_transporter: false
    };
  };

  const initialNewJobState: Partial<Job> = getInitialNewJobState(activeBranch);

  const [newJob, setNewJob] = useState<Partial<Job>>(() => getInitialNewJobState(activeBranch));

  // Switch branch inside job modal: converts AE- prefix to QATAR- or KSA-, and changes phone default to Qatar / KSA
  const handleModalBranchChange = (targetBranch: BranchCode) => {
    const targetPrefix = getBranchJobPrefix(targetBranch);
    const targetPhoneCode = getBranchPhoneCode(targetBranch);

    setNewJob(prev => {
      let currentId = prev.id || '';
      const oldPrefixes = ['AE-', 'QA-', 'QAT-', 'QATAR-', 'KSA-'];
      let replaced = false;
      for (const p of oldPrefixes) {
        if (currentId.startsWith(p)) {
          currentId = `${targetPrefix}${currentId.slice(p.length)}`;
          replaced = true;
          break;
        }
      }
      if (!replaced) {
        currentId = currentId.trim() ? `${targetPrefix}${currentId}` : targetPrefix;
      }

      const phoneParts = (prev.shipper_phone || '').trim().split(' ');
      const numberPart = phoneParts.length > 1 ? phoneParts.slice(1).join(' ') : '';
      const newPhone = `${targetPhoneCode} ${numberPart}`.trimEnd() + (numberPart ? '' : ' ');

      return {
        ...prev,
        branch: targetBranch,
        id: currentId,
        shipper_phone: newPhone
      };
    });
  };

  // Synchronize Job prefix and phone code whenever activeBranch changes (unless editing an existing job)
  useEffect(() => {
    if (!isEditingMode) {
      setNewJob(prev => {
        const oldPrefixes = ['AE-', 'QA-', 'QAT-', 'QATAR-', 'KSA-'];
        const isPristineId = !prev.id || oldPrefixes.includes(prev.id.trim());
        const jobPrefix = getBranchJobPrefix(activeBranch);
        const phoneCode = getBranchPhoneCode(activeBranch);
        
        let nextId = jobPrefix;
        if (!isPristineId && prev.id) {
          let foundPrefix = false;
          for (const p of oldPrefixes) {
            if (prev.id.startsWith(p)) {
              nextId = `${jobPrefix}${prev.id.slice(p.length)}`;
              foundPrefix = true;
              break;
            }
          }
          if (!foundPrefix) {
            nextId = `${jobPrefix}${prev.id}`;
          }
        }

        const phoneParts = (prev.shipper_phone || '').trim().split(' ');
        const hasNumberPart = phoneParts.length > 1 && phoneParts[1].length > 0;
        const numberDigits = hasNumberPart ? phoneParts.slice(1).join(' ') : '';
        const nextPhone = `${phoneCode} ${numberDigits}`.trimEnd() + (numberDigits ? '' : ' ');

        return {
          ...prev,
          branch: activeBranch,
          id: nextId,
          shipper_phone: nextPhone
        };
      });
    }
  }, [activeBranch, isEditingMode]);
  const [dayDates, setDayDates] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'Standard' | 'VIP' | 'VVIP'>('ALL');
  
  // Export State
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportStartDate, setExportStartDate] = useState(getUAEToday());
  const [exportEndDate, setExportEndDate] = useState(getUAEToday());
  const [exportFilterType, setExportFilterType] = useState<'ALL' | 'OUTSOURCE_ONLY' | 'IN_HOUSE_ONLY' | 'SPECIFIC_VENDOR'>('ALL');
  const [exportSelectedVendor, setExportSelectedVendor] = useState<string>('ALL');
  const [availableVendors, setAvailableVendors] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  // Smart opener that sets date range matching the currently viewed month/period
  const handleOpenExportModal = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const startOfMonth = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const endDay = new Date(year, month + 1, 0).getDate();
    const endOfMonth = `${year}-${String(month + 1).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`;

    setExportStartDate(startOfMonth);
    setExportEndDate(endOfMonth);
    setExportError(null);
    setExportSuccess(null);
    setIsExporting(false);
    setShowExportModal(true);
  };

  // Collect unique vendors list whenever export modal is opened
  useEffect(() => {
    if (!showExportModal) return;

    const fetchVendorsList = async () => {
      const vendorSet = new Set<string>();

      // Collect from personnel
      (personnel || []).forEach(p => {
        if (p.vendor_name && p.vendor_name.trim()) vendorSet.add(p.vendor_name.trim());
      });

      // Collect from vehicles
      (vehicles || []).forEach(v => {
        if (v.vendor_name && v.vendor_name.trim()) vendorSet.add(v.vendor_name.trim());
      });

      // Collect from database 'vendors' table
      try {
        const { data } = await supabase.from('vendors').select('name');
        if (data && Array.isArray(data)) {
          data.forEach((v: any) => {
            if (v.name && v.name.trim()) vendorSet.add(v.name.trim());
          });
        }
      } catch (err) {
        console.error('Failed to load vendors for export filter:', err);
      }

      setAvailableVendors(Array.from(vendorSet).sort());
    };

    fetchVendorsList();
  }, [showExportModal, personnel, vehicles]);

  // Helper to resolve resource vendor details for a job
  const getJobResourceVendorInfo = (job: Job) => {
    const vendorSet = new Set<string>();
    let isOutsourced = false;
    const safePersonnel = personnel || [];
    const safeVehicles = vehicles || [];

    // Check Team Leader
    if (job.team_leader && job.team_leader !== '-') {
      const p = safePersonnel.find(item => item.name?.toLowerCase() === job.team_leader?.trim().toLowerCase());
      if (p?.is_outsource || p?.vendor_name) {
        isOutsourced = true;
        if (p.vendor_name?.trim()) vendorSet.add(p.vendor_name.trim());
        else vendorSet.add('Outsourced Labor');
      }
    }

    // Check Writer Crew
    if (job.writer_crew && Array.isArray(job.writer_crew)) {
      job.writer_crew.forEach(member => {
        if (!member) return;
        const p = safePersonnel.find(item => item.name?.toLowerCase() === member.trim().toLowerCase());
        if (p?.is_outsource || p?.vendor_name) {
          isOutsourced = true;
          if (p.vendor_name?.trim()) vendorSet.add(p.vendor_name.trim());
          else vendorSet.add('Outsourced Labor');
        }
      });
    }

    // Check Vehicles
    const allVehicles: string[] = job.vehicles && job.vehicles.length > 0
      ? job.vehicles
      : (job.vehicle ? job.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);

    allVehicles.forEach(veh => {
      if (!veh) return;
      const vObj = safeVehicles.find(v => v.name?.toLowerCase() === veh.toLowerCase() || v.plate?.toLowerCase() === veh.toLowerCase());
      if (vObj?.is_outsource || vObj?.vendor_name) {
        isOutsourced = true;
        if (vObj.vendor_name?.trim()) vendorSet.add(vObj.vendor_name.trim());
        else vendorSet.add('Outsourced Vehicle');
      }
    });

    const vendorList = Array.from(vendorSet);
    return {
      isOutsourced: isOutsourced || vendorList.length > 0,
      vendorList,
      vendorDisplay: vendorList.length > 0 ? vendorList.join(', ') : (isOutsourced ? 'Outsourced' : 'In-House')
    };
  };

  // Compute matching jobs for export preview & execution
  const matchingExportJobs = jobs.filter(job => {
    if (job.is_warehouse_activity || job.is_import_clearance || job.is_transporter) return false;
    if (job.job_date < exportStartDate || job.job_date > exportEndDate) return false;

    const { isOutsourced, vendorList } = getJobResourceVendorInfo(job);

    if (exportFilterType === 'OUTSOURCE_ONLY') {
      if (!isOutsourced) return false;
      if (exportSelectedVendor !== 'ALL') {
        const hasVendor = vendorList.some(v => v.toLowerCase() === exportSelectedVendor.toLowerCase());
        if (!hasVendor) return false;
      }
    } else if (exportFilterType === 'IN_HOUSE_ONLY') {
      if (isOutsourced) return false;
    } else if (exportFilterType === 'SPECIFIC_VENDOR') {
      if (exportSelectedVendor !== 'ALL') {
        const hasVendor = vendorList.some(v => v.toLowerCase() === exportSelectedVendor.toLowerCase());
        if (!hasVendor) return false;
      } else {
        if (!isOutsourced) return false;
      }
    }

    return true;
  });

  const handleExportExcel = () => {
    try {
      setIsExporting(true);
      setExportError(null);
      setExportSuccess(null);

      const jobsToExport = matchingExportJobs;

      if (jobsToExport.length === 0) {
        setExportError('No jobs found for the selected filter criteria and date range.');
        setIsExporting(false);
        return;
      }

      const safeUsers = users || [];
      const safePersonnel = personnel || [];

      // Map to required format
      const data = jobsToExport.map(job => {
        const requester = safeUsers.find(u => u.employee_id === job.requester_id);
        const { isOutsourced, vendorDisplay } = getJobResourceVendorInfo(job);
        
        const allVehicles: string[] = job.vehicles && job.vehicles.length > 0
          ? job.vehicles
          : (job.vehicle ? job.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);
        
        const buses = allVehicles.filter(v => /bus/i.test(v));
        const trucks = allVehicles.filter(v => !/bus/i.test(v));

        const crewAssigned = job.writer_crew && job.writer_crew.length > 0
          ? job.writer_crew.join(', ')
          : '-';
        const crewTabbed = job.writer_crew && job.writer_crew.length > 0
          ? job.writer_crew.join('\t')
          : '-';
        const busAssigned = buses.length > 0 ? buses.join(', ') : '-';
        const truckAssigned = trucks.length > 0 ? trucks.join(', ') : '-';

        // Get crew-specific outsource company info
        const crewVendorSet = new Set<string>();
        if (job.team_leader && job.team_leader !== '-') {
          const p = safePersonnel.find(item => item.name?.toLowerCase() === job.team_leader?.trim().toLowerCase());
          if (p?.vendor_name?.trim()) crewVendorSet.add(p.vendor_name.trim());
          else if (p?.is_outsource) crewVendorSet.add('Outsourced');
        }
        if (job.writer_crew && Array.isArray(job.writer_crew)) {
          job.writer_crew.forEach(member => {
            if (!member) return;
            const p = safePersonnel.find(item => item.name?.toLowerCase() === member.trim().toLowerCase());
            if (p?.vendor_name?.trim()) crewVendorSet.add(p.vendor_name.trim());
            else if (p?.is_outsource) crewVendorSet.add('Outsourced');
          });
        }
        const crewOutsourceCompany = crewVendorSet.size > 0 ? Array.from(crewVendorSet).join(', ') : 'In-House';

        return {
          'Job no.': job.id,
          'Date': job.job_date,
          'Shipper Name': job.shipper_name,
          'Location': job.location || '',
          'Requestor': requester ? requester.name : (job.requester_id || '-'),
          'Resource Source': isOutsourced ? 'Outsourced' : 'In-House',
          'Outsource Company': vendorDisplay,
          'Vendor Name': vendorDisplay,
          'Assigned Crew Leader': job.team_leader || '-',
          'Team Leader': job.team_leader || '-',
          'Truck Qty': job.truck_qty || (trucks.length || 1),
          'Truck': truckAssigned,
          'Crew Bus': busAssigned,
          'Truck Assigned': truckAssigned,
          'Bus Assigned': busAssigned,
          'Crew Count': job.writer_crew ? job.writer_crew.length : 0,
          'Outsource Company (Crew)': crewOutsourceCompany,
          'Crew': crewAssigned,
          'Crew Assigned': crewAssigned,
          'Crew Assigned (Tabbed)': crewTabbed,
          'Crew Member 1': job.writer_crew?.[0] || '-',
          'Crew Member 2': job.writer_crew?.[1] || '-',
          'Crew Member 3': job.writer_crew?.[2] || '-',
          'Crew Member 4': job.writer_crew?.[3] || '-',
          'Crew Member 5': job.writer_crew?.[4] || '-',
          'Crew Member 6': job.writer_crew?.[5] || '-',
          'Crew Member 7': job.writer_crew?.[6] || '-',
          'Crew Member 8': job.writer_crew?.[7] || '-',
          'Crew Member 9': job.writer_crew?.[8] || '-',
          'Crew Member 10': job.writer_crew?.[9] || '-',
          'CBM': job.volume_cbm || 0,
          'Shipment Details': job.shipment_details || '',
          'Loading Type': job.loading_type || ''
        };
      });

      // Create worksheet
      const ws = XLSX.utils.json_to_sheet(data);
      
      // Auto-size columns
      const colWidths = [
        { wch: 18 }, // Job no.
        { wch: 12 }, // Date
        { wch: 25 }, // Shipper Name
        { wch: 30 }, // Location
        { wch: 20 }, // Requestor
        { wch: 16 }, // Resource Source
        { wch: 22 }, // Outsource Company
        { wch: 22 }, // Vendor Name
        { wch: 20 }, // Assigned Crew Leader
        { wch: 20 }, // Team Leader
        { wch: 20 }, // Truck
        { wch: 20 }, // Crew Bus
        { wch: 20 }, // Truck Assigned
        { wch: 20 }, // Bus Assigned
        { wch: 12 }, // Crew Count
        { wch: 25 }, // Outsource Company (Crew)
        { wch: 25 }, // Crew
        { wch: 25 }, // Crew Assigned
        { wch: 30 }, // Crew Assigned (Tabbed)
        { wch: 18 }, // Crew 1..10
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 18 },
        { wch: 10 }, // CBM
        { wch: 20 }, // Shipment Details
        { wch: 20 }  // Loading Type
      ];
      ws['!cols'] = colWidths;

      // Create workbook
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Job Schedule');

      // Generate Crew Count Summary Sheet
      const crewCounts: Record<string, { count: number, vendor: string }> = {};
      const tabularCrewRows: any[] = [];

      jobsToExport.forEach(job => {
        const allVehicles: string[] = job.vehicles && job.vehicles.length > 0
          ? job.vehicles
          : (job.vehicle ? job.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);
        const buses = allVehicles.filter(v => /bus/i.test(v));
        const trucks = allVehicles.filter(v => !/bus/i.test(v));
        const busAssigned = buses.length > 0 ? buses.join(', ') : '-';
        const truckAssigned = trucks.length > 0 ? trucks.join(', ') : '-';

        // Leader entry
        if (job.team_leader && job.team_leader.trim() && job.team_leader !== '-') {
          const leaderName = job.team_leader.trim();
          const leaderPerson = safePersonnel.find(p => p.name?.toLowerCase() === leaderName.toLowerCase());
          const leaderVendor = leaderPerson?.vendor_name?.trim() || (leaderPerson?.is_outsource ? 'Outsourced' : 'In-House');

          const isMatchVendor = exportSelectedVendor === 'ALL' ||
            leaderVendor.toLowerCase() === exportSelectedVendor.toLowerCase();

          if (isMatchVendor) {
            if (!crewCounts[leaderName]) crewCounts[leaderName] = { count: 0, vendor: leaderVendor };
            crewCounts[leaderName].count += 1;

            tabularCrewRows.push({
              'Job no.': job.id,
              'Date': job.job_date,
              'Shipper Name': job.shipper_name,
              'Outsource Company': leaderVendor,
              'Crew Member': leaderName,
              'Role': 'Team Leader',
              'Assigned Crew Leader': job.team_leader,
              'Source': leaderPerson?.is_outsource ? 'Outsourced' : 'In-House',
              'Truck': truckAssigned,
              'Crew Bus': busAssigned
            });
          }
        }

        // Crew entries
        if (job.writer_crew && Array.isArray(job.writer_crew)) {
          job.writer_crew.forEach(member => {
            if (!member) return;
            const name = member.trim();
            if (name) {
              const crewPerson = safePersonnel.find(p => p.name?.toLowerCase() === name.toLowerCase());
              const crewVendor = crewPerson?.vendor_name?.trim() || (crewPerson?.is_outsource ? 'Outsourced' : 'In-House');

              const isMatchVendor = exportSelectedVendor === 'ALL' ||
                crewVendor.toLowerCase() === exportSelectedVendor.toLowerCase();

              if (isMatchVendor) {
                if (!crewCounts[name]) crewCounts[name] = { count: 0, vendor: crewVendor };
                crewCounts[name].count += 1;

                tabularCrewRows.push({
                  'Job no.': job.id,
                  'Date': job.job_date,
                  'Shipper Name': job.shipper_name,
                  'Outsource Company': crewVendor,
                  'Crew Member': name,
                  'Role': 'Crew Member',
                  'Assigned Crew Leader': job.team_leader || '-',
                  'Source': crewPerson?.is_outsource ? 'Outsourced' : 'In-House',
                  'Truck': truckAssigned,
                  'Crew Bus': busAssigned
                });
              }
            }
          });
        }
      });

      const crewSummaryData = Object.entries(crewCounts)
        .map(([crewName, data]) => ({
          'Crew Member Name': crewName,
          'Outsource Company': data.vendor,
          'Total Jobs Assigned': data.count
        }))
        .sort((a, b) => b['Total Jobs Assigned'] - a['Total Jobs Assigned']);

      if (crewSummaryData.length > 0) {
        const crewWs = XLSX.utils.json_to_sheet(crewSummaryData);
        crewWs['!cols'] = [{ wch: 30 }, { wch: 25 }, { wch: 20 }];
        XLSX.utils.book_append_sheet(wb, crewWs, 'Crew Count Summary');
      }

      if (tabularCrewRows.length > 0) {
        const tabCrewWs = XLSX.utils.json_to_sheet(tabularCrewRows);
        tabCrewWs['!cols'] = [
          { wch: 18 }, // Job no.
          { wch: 12 }, // Date
          { wch: 25 }, // Shipper Name
          { wch: 25 }, // Outsource Company
          { wch: 25 }, // Crew Member
          { wch: 15 }, // Role
          { wch: 20 }, // Assigned Crew Leader
          { wch: 15 }, // Source
          { wch: 20 }, // Truck
          { wch: 20 }  // Crew Bus
        ];
        XLSX.utils.book_append_sheet(wb, tabCrewWs, 'Tabular Crew List');
      }

      // Generate file name
      const filterTag = exportFilterType === 'OUTSOURCE_ONLY' 
        ? `_Outsourced${exportSelectedVendor !== 'ALL' ? '_' + exportSelectedVendor.replace(/\s+/g, '_') : ''}` 
        : exportFilterType === 'IN_HOUSE_ONLY' 
          ? '_InHouse' 
          : exportFilterType === 'SPECIFIC_VENDOR' && exportSelectedVendor !== 'ALL'
            ? `_${exportSelectedVendor.replace(/\s+/g, '_')}`
            : '';

      const fileName = `Job_Schedule_Report_${exportStartDate}_to_${exportEndDate}${filterTag}.xlsx`;

      // Download file using reliable universal download helper
      downloadExcelWorkbook(wb, fileName);
      setExportSuccess(`Excel report downloaded successfully (${jobsToExport.length} jobs)!`);

      setTimeout(() => {
        setIsExporting(false);
        setShowExportModal(false);
      }, 1000);
    } catch (err: any) {
      console.error('Failed to export Excel report:', err);
      setExportError(err?.message || 'An error occurred while generating the Excel report.');
      setIsExporting(false);
    }
  };

  // Sync newJob date with currently selected view date when modal opens (only for new jobs)
  useEffect(() => {
    if (showModal && !isEditingMode) {
        setNewJob(prev => ({ ...prev, job_date: selectedDate }));
    }
  }, [showModal, selectedDate, isEditingMode]);

  // Friday Auto-Backup Download for Admins (retaining backup of 1 month back)
  useEffect(() => {
    if (!currentUser || !jobs || jobs.length === 0) return;

    const isOpsAdmin = currentUser.employee_id === 'OPS-ADMIN-01' || currentUser.employee_id === 'OPS-ADMIN-02' || currentUser.name.toLowerCase().includes('karthik') || currentUser.name.toLowerCase().includes('reena');
    const isAdmin = currentUser.role === UserRole.ADMIN || isOpsAdmin;
    if (!isAdmin) return;

    const uaeTodayStr = getUAEToday();
    if (!uaeTodayStr) return;

    // Determine if today (in UAE time) is Friday
    const uaeTodayDate = new Date(`${uaeTodayStr}T00:00:00`);
    const isFriday = uaeTodayDate.getDay() === 5;

    if (!isFriday) return;

    const localStorageKey = `friday_auto_backup_${uaeTodayStr}`;
    const alreadyDownloaded = safeLocalStorage.getItem(localStorageKey) === 'downloaded';

    if (!alreadyDownloaded) {
      // Calculate 1 month back from today
      const oneMonthBackDate = new Date(uaeTodayDate);
      oneMonthBackDate.setMonth(oneMonthBackDate.getMonth() - 1);
      const oneMonthBackStr = oneMonthBackDate.toISOString().split('T')[0];

      // Filter jobs scheduled in the 1 month back range
      const jobsToBackup = jobs.filter(job => {
        return job.job_date >= oneMonthBackStr && job.job_date <= uaeTodayStr;
      });

      // Prepare the Excel data
      const data = jobsToBackup.map(job => {
        const requester = users?.find(u => u.employee_id === job.requester_id);
        const allVehicles: string[] = job.vehicles && job.vehicles.length > 0
          ? job.vehicles
          : (job.vehicle ? job.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);
        const buses = allVehicles.filter(v => /bus/i.test(v));
        const trucks = allVehicles.filter(v => !/bus/i.test(v));
        const crewAssigned = job.writer_crew && job.writer_crew.length > 0 ? job.writer_crew.join(', ') : '-';
        const crewTabbed = job.writer_crew && job.writer_crew.length > 0 ? job.writer_crew.join('\t') : '-';

        const busAssigned = buses.length > 0 ? buses.join(', ') : '-';
        const truckAssigned = trucks.length > 0 ? trucks.join(', ') : '-';

        return {
          'Job no.': job.id,
          'Date': job.job_date,
          'Shipper Name': job.shipper_name,
          'Location': job.location || '',
          'Requestor': requester ? requester.name : job.requester_id,
          'Assigned Crew Leader': job.team_leader || '-',
          'Team Leader': job.team_leader || '-',
          'Truck': truckAssigned,
          'Crew Bus': busAssigned,
          'Truck Assigned': truckAssigned,
          'Bus Assigned': busAssigned,
          'Crew Count': job.writer_crew ? job.writer_crew.length : 0,
          'Crew Assigned': crewAssigned,
          'Crew Assigned (Tabbed)': crewTabbed,
          'Crew Member 1': job.writer_crew?.[0] || '-',
          'Crew Member 2': job.writer_crew?.[1] || '-',
          'Crew Member 3': job.writer_crew?.[2] || '-',
          'Crew Member 4': job.writer_crew?.[3] || '-',
          'Crew Member 5': job.writer_crew?.[4] || '-',
          'Crew Member 6': job.writer_crew?.[5] || '-',
          'Crew Member 7': job.writer_crew?.[6] || '-',
          'Crew Member 8': job.writer_crew?.[7] || '-',
          'Crew Member 9': job.writer_crew?.[8] || '-',
          'Crew Member 10': job.writer_crew?.[9] || '-',
          'CBM': job.volume_cbm || 0,
          'Shipment Details': job.shipment_details || '',
          'Loading Type': job.loading_type,
          'Status': job.status || '',
          'Assigned To': job.assigned_to || 'Unassigned'
        };
      });

      // Generate spreadsheet
      const ws = XLSX.utils.json_to_sheet(data);
      const colWidths = [
        { wch: 15 }, // Job no.
        { wch: 12 }, // Date
        { wch: 25 }, // Shipper Name
        { wch: 30 }, // Location
        { wch: 20 }, // Requestor
        { wch: 20 }, // Assigned Crew Leader
        { wch: 20 }, // Team Leader
        { wch: 20 }, // Truck
        { wch: 20 }, // Crew Bus
        { wch: 20 }, // Truck Assigned
        { wch: 20 }, // Bus Assigned
        { wch: 12 }, // Crew Count
        { wch: 25 }, // Crew Assigned
        { wch: 30 }, // Crew Assigned (Tabbed)
        { wch: 18 }, // Crew 1
        { wch: 18 }, // Crew 2
        { wch: 18 }, // Crew 3
        { wch: 18 }, // Crew 4
        { wch: 18 }, // Crew 5
        { wch: 18 }, // Crew 6
        { wch: 18 }, // Crew 7
        { wch: 18 }, // Crew 8
        { wch: 18 }, // Crew 9
        { wch: 18 }, // Crew 10
        { wch: 10 }, // CBM
        { wch: 20 }, // Shipment Details
        { wch: 20 }, // Loading Type
        { wch: 15 }, // Status
        { wch: 15 }  // Assigned To
      ];
      ws['!cols'] = colWidths;

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Weekly Backup');

      // Add Crew Summary & Tabular Crew List to Backup
      const crewCounts: Record<string, number> = {};
      const tabularCrewRows: any[] = [];

      jobsToBackup.forEach(job => {
        const allVehicles: string[] = job.vehicles && job.vehicles.length > 0
          ? job.vehicles
          : (job.vehicle ? job.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);
        const buses = allVehicles.filter(v => /bus/i.test(v));
        const trucks = allVehicles.filter(v => !/bus/i.test(v));
        const busAssigned = buses.length > 0 ? buses.join(', ') : '-';
        const truckAssigned = trucks.length > 0 ? trucks.join(', ') : '-';

        if (job.team_leader && job.team_leader.trim() && job.team_leader !== '-') {
          const leaderName = job.team_leader.trim();
          crewCounts[leaderName] = (crewCounts[leaderName] || 0) + 1;
          tabularCrewRows.push({
            'Job no.': job.id,
            'Date': job.job_date,
            'Shipper Name': job.shipper_name,
            'Assigned Crew Leader': job.team_leader,
            'Crew Member': leaderName,
            'Role': 'Team Leader',
            'Truck': truckAssigned,
            'Crew Bus': busAssigned
          });
        }

        if (job.writer_crew && Array.isArray(job.writer_crew)) {
          job.writer_crew.forEach(member => {
            const name = member.trim();
            if (name) {
              crewCounts[name] = (crewCounts[name] || 0) + 1;
              tabularCrewRows.push({
                'Job no.': job.id,
                'Date': job.job_date,
                'Shipper Name': job.shipper_name,
                'Assigned Crew Leader': job.team_leader || '-',
                'Crew Member': name,
                'Role': 'Crew Member',
                'Truck': truckAssigned,
                'Crew Bus': busAssigned
              });
            }
          });
        }
      });

      const crewSummaryData = Object.entries(crewCounts)
        .map(([crewName, count]) => ({
          'Crew Member Name': crewName,
          'Total Jobs Assigned': count
        }))
        .sort((a, b) => b['Total Jobs Assigned'] - a['Total Jobs Assigned']);

      if (crewSummaryData.length > 0) {
        const crewWs = XLSX.utils.json_to_sheet(crewSummaryData);
        crewWs['!cols'] = [{ wch: 30 }, { wch: 20 }];
        XLSX.utils.book_append_sheet(wb, crewWs, 'Crew Count Summary');
      }

      if (tabularCrewRows.length > 0) {
        const tabCrewWs = XLSX.utils.json_to_sheet(tabularCrewRows);
        tabCrewWs['!cols'] = [
          { wch: 15 }, // Job no.
          { wch: 12 }, // Date
          { wch: 25 }, // Shipper Name
          { wch: 20 }, // Assigned Crew Leader
          { wch: 25 }, // Crew Member
          { wch: 15 }, // Role
          { wch: 20 }, // Truck
          { wch: 20 }  // Crew Bus
        ];
        XLSX.utils.book_append_sheet(wb, tabCrewWs, 'Tabular Crew List');
      }

      const fileName = `Job_Schedule_AutoBackup_${uaeTodayStr}.xlsx`;
      XLSX.writeFile(wb, fileName);

      // Mark as downloaded to avoid repeating on refresh/navigation
      safeLocalStorage.setItem(localStorageKey, 'downloaded');
      console.log(`Automatic Friday backup completed successfully: ${fileName}`);
    }
  }, [currentUser, jobs, users]);

  const calculateConsecutiveDates = (startDate: string, duration: number, sundayHandling?: string): string[] => {
    const dates: string[] = [];
    if (!startDate) return dates;
    let currentDate = new Date(`${startDate}T00:00:00Z`);
    let daysScheduled = 0;
    while (daysScheduled < duration) {
      const isSunday = currentDate.getUTCDay() === 0;
      if (isSunday && sundayHandling !== 'Include') {
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
        continue;
      }
      dates.push(currentDate.toISOString().split('T')[0]);
      daysScheduled++;
      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }
    return dates;
  };

  useEffect(() => {
    if (showModal && newJob.job_date && newJob.duration) {
      if (!isEditingMode || dayDates.length !== newJob.duration) {
        const calculated = calculateConsecutiveDates(newJob.job_date, newJob.duration, newJob.sunday_handling);
        setDayDates(calculated);
      }
    }
  }, [showModal, newJob.job_date, newJob.duration, newJob.sunday_handling, isEditingMode]);

  const handleCloseModal = () => {
    setShowModal(false);
    setIsModalExpanded(false);
    setNewJob(getInitialNewJobState(activeBranch));
    setDayDates([]);
    setOriginalDayDates([]);
    setModalError(null);
    setIsEditingMode(false);
    setSelectedJob(null);
  };

  const generateUniqueId = () => {
    const currentBranch = newJob.branch || activeBranch;
    const currentPrefix = getBranchJobPrefix(currentBranch);
    const random = Math.floor(1000 + Math.random() * 9000);
    const suffix = new Date().getFullYear().toString().slice(-2);
    setNewJob(prev => ({ ...prev, id: `${currentPrefix}${random}-${suffix}` }));
  };

  const getJobDayLabel = (job: Job) => {
    return getJobDayLabelFromUtils(job.id, job.duration);
  };

  const [hoveredJobCleanNo, setHoveredJobCleanNo] = useState<string | null>(null);

  const isMultiDayJob = (job: Job) => {
    if (job.duration && job.duration > 1) return true;
    if (job.id.includes('#day') || job.id.toLowerCase().includes('-d')) return true;
    return false;
  };

  const getJobGroupColors = (jobId: string) => {
    const cleanNo = getCleanJobNo(jobId);
    if (!cleanNo) {
      return {
        bg: 'bg-slate-50',
        text: 'text-slate-800',
        border: 'border-slate-200',
        borderL: 'border-l-slate-400',
        badge: 'bg-slate-100 border-slate-200 text-slate-700',
        line: 'bg-slate-400',
        ring: 'ring-slate-300',
        hoverBg: 'hover:bg-slate-100/80',
        glow: 'shadow-slate-100',
        activeBg: 'bg-slate-100'
      };
    }
    
    let hash = 0;
    for (let i = 0; i < cleanNo.length; i++) {
      hash = cleanNo.charCodeAt(i) + ((hash << 5) - hash);
    }
    
    const palettes = [
      {
        bg: 'bg-violet-50/70',
        text: 'text-violet-900',
        border: 'border-violet-200',
        borderL: 'border-l-violet-500',
        badge: 'bg-violet-100 border-violet-200 text-violet-700',
        line: 'bg-violet-500',
        ring: 'ring-violet-400',
        hoverBg: 'hover:bg-violet-100/60',
        glow: 'shadow-violet-100',
        activeBg: 'bg-violet-100/90'
      },
      {
        bg: 'bg-emerald-50/70',
        text: 'text-emerald-900',
        border: 'border-emerald-200',
        borderL: 'border-l-emerald-500',
        badge: 'bg-emerald-100 border-emerald-200 text-emerald-700',
        line: 'bg-emerald-500',
        ring: 'ring-emerald-400',
        hoverBg: 'hover:bg-emerald-100/60',
        glow: 'shadow-emerald-100',
        activeBg: 'bg-emerald-100/90'
      },
      {
        bg: 'bg-amber-50/70',
        text: 'text-amber-950',
        border: 'border-amber-200',
        borderL: 'border-l-amber-500',
        badge: 'bg-amber-100 border-amber-200 text-amber-800',
        line: 'bg-amber-500',
        ring: 'ring-amber-400',
        hoverBg: 'hover:bg-amber-100/60',
        glow: 'shadow-amber-100',
        activeBg: 'bg-amber-100/90'
      },
      {
        bg: 'bg-cyan-50/70',
        text: 'text-cyan-900',
        border: 'border-cyan-200',
        borderL: 'border-l-cyan-500',
        badge: 'bg-cyan-100 border-cyan-200 text-cyan-700',
        line: 'bg-cyan-500',
        ring: 'ring-cyan-400',
        hoverBg: 'hover:bg-cyan-100/60',
        glow: 'shadow-cyan-100',
        activeBg: 'bg-cyan-100/90'
      },
      {
        bg: 'bg-rose-50/70',
        text: 'text-rose-900',
        border: 'border-rose-200',
        borderL: 'border-l-rose-500',
        badge: 'bg-rose-100 border-rose-200 text-rose-700',
        line: 'bg-rose-500',
        ring: 'ring-rose-400',
        hoverBg: 'hover:bg-rose-100/60',
        glow: 'shadow-rose-100',
        activeBg: 'bg-rose-100/90'
      },
      {
        bg: 'bg-indigo-50/70',
        text: 'text-indigo-900',
        border: 'border-indigo-200',
        borderL: 'border-l-indigo-500',
        badge: 'bg-indigo-100 border-indigo-200 text-indigo-700',
        line: 'bg-indigo-500',
        ring: 'ring-indigo-400',
        hoverBg: 'hover:bg-indigo-100/60',
        glow: 'shadow-indigo-100',
        activeBg: 'bg-indigo-100/90'
      },
      {
        bg: 'bg-teal-50/70',
        text: 'text-teal-900',
        border: 'border-teal-200',
        borderL: 'border-l-teal-500',
        badge: 'bg-teal-100 border-teal-200 text-teal-700',
        line: 'bg-teal-500',
        ring: 'ring-teal-400',
        hoverBg: 'hover:bg-teal-100/60',
        glow: 'shadow-teal-100',
        activeBg: 'bg-teal-100/90'
      },
    ];
    
    const index = Math.abs(hash) % palettes.length;
    return palettes[index];
  };

  const getJobTimelineData = (job: Job) => {
    if (!isMultiDayJob(job)) return null;
    const cleanNo = getCleanJobNo(job.id);
    if (!cleanNo) return null;
    const subMatch = job.id.match(/#sub\d+/);
    const subTag = subMatch ? subMatch[0] : '';
    const related = jobs
      .filter(j => {
        if (getCleanJobNo(j.id) !== cleanNo) return false;
        if (!isMultiDayJob(j)) return false;
        if (subTag) return j.id.includes(subTag);
        return !j.id.includes('#sub');
      })
      .sort((a, b) => a.job_date.localeCompare(b.job_date));

    const dates = related.map(j => ({
      id: j.id,
      date: j.job_date,
      dayNum: getJobDayNumber(j.id),
      isCurrent: j.id === job.id,
    }));
    return {
      dates,
      total: job.duration || dates.length,
      currentDay: getJobDayNumber(job.id),
    };
  };

  // Filter jobs based on selected date OR global search filter, and priority filter
  const filteredJobs = jobs.filter(j => {
    if (j.is_warehouse_activity || j.is_import_clearance || j.is_transporter) return false;
    if (j.status === JobStatus.REJECTED) return false;
    if (!filter && j.job_date !== selectedDate) return false;
    
    // Priority filter (ALL, Standard, VIP, VVIP)
    if (priorityFilter !== 'ALL') {
      const p = j.priority === 'VVIP' ? 'VVIP' : (j.priority === 'VIP' || j.priority === 'HIGH') ? 'VIP' : 'Standard';
      if (p !== priorityFilter) return false;
    }

    if (filter) {
      const q = filter.toLowerCase().trim();
      const matchSearch = j.id.toLowerCase().includes(q) || 
                          j.shipper_name.toLowerCase().includes(q) ||
                          (j.priority && j.priority.toLowerCase().includes(q)) ||
                          (j.team_leader && j.team_leader.toLowerCase().includes(q)) ||
                          (Array.isArray(j.writer_crew) && j.writer_crew.some(c => c.toLowerCase().includes(q)));
      if (!matchSearch) return false;
    }

    return true;
  });

  const handleEditClick = (e: React.MouseEvent, job: Job) => {
    e.stopPropagation();
    setSelectedJob(job);
    const cleanId = getCleanJobNo(job.id);
    const dur = job.duration || 1;
    const normalizedPriority = (job.priority === 'VVIP' ? 'VVIP' : (job.priority === 'VIP' || job.priority === 'HIGH') ? 'VIP' : 'Standard') as Priority;
    setNewJob({
      ...job,
      id: cleanId,
      priority: normalizedPriority,
      duration: dur
    });
    setIsEditingMode(true);
    setModalError(null);

    const isMulti = isMultiDayJob(job);
    if (isMulti) {
      const cleanNo = getCleanJobNo(job.id);
      const subMatch = job.id.match(/#sub\d+/);
      const subTag = subMatch ? subMatch[0] : '';
      const related = jobs
        .filter(j => {
          if (getCleanJobNo(j.id) !== cleanNo) return false;
          if (!isMultiDayJob(j)) return false;
          if (subTag) return j.id.includes(subTag);
          return !j.id.includes('#sub');
        })
        .sort((a, b) => getJobDayNumber(a.id) - getJobDayNumber(b.id));
      
      if (related.length > 0) {
        const dates = related.map(r => r.job_date);
        setDayDates(dates);
        setOriginalDayDates(dates);
        setNewJob(prev => ({ ...prev, id: cleanId, duration: related.length, job_date: dates[0] || job.job_date }));
      } else {
        setDayDates([job.job_date]);
        setOriginalDayDates([job.job_date]);
      }
    } else {
      setDayDates([job.job_date]);
      setOriginalDayDates([job.job_date]);
    }

    setShowModal(true);
  };

  const handleStartDateChange = (newDate: string) => {
    if (isStartDateLocked) return;
    setModalError(null);
    setNewJob(prev => ({ ...prev, job_date: newDate }));
    if (!newDate) return;
    const currentDuration = newJob.duration || 1;
    if (currentDuration <= 1) {
      setDayDates([newDate]);
    } else {
      const oldStart = dayDates[0] || newJob.job_date;
      if (oldStart && oldStart !== newDate) {
        const oldDateObj = new Date(`${oldStart}T00:00:00Z`);
        const newDateObj = new Date(`${newDate}T00:00:00Z`);
        const diffMs = newDateObj.getTime() - oldDateObj.getTime();
        const updatedDates = dayDates.map((d, idx) => {
          if (idx === 0) return newDate;
          if (isEditingMode && !isFullAdmin && originalDayDates[idx] && originalDayDates[idx] < today) {
            return originalDayDates[idx];
          }
          if (!d) return newDate;
          const subDateObj = new Date(`${d}T00:00:00Z`);
          return new Date(subDateObj.getTime() + diffMs).toISOString().split('T')[0];
        });
        while (updatedDates.length < currentDuration) {
          let lastDate = new Date(`${updatedDates[updatedDates.length - 1] || newDate}T00:00:00Z`);
          lastDate.setUTCDate(lastDate.getUTCDate() + 1);
          updatedDates.push(lastDate.toISOString().split('T')[0]);
        }
        setDayDates(updatedDates.slice(0, currentDuration));
      } else {
        let dt = new Date(`${newDate}T00:00:00Z`);
        const dates: string[] = [];
        for (let i = 0; i < currentDuration; i++) {
          dates.push(dt.toISOString().split('T')[0]);
          dt.setUTCDate(dt.getUTCDate() + 1);
        }
        setDayDates(dates);
      }
    }
  };

  const handleDurationChange = (newDuration: number) => {
    const minDuration = lockedPastDaysCount > 0 ? lockedPastDaysCount : 1;
    const dur = Math.max(minDuration, Math.min(30, newDuration));
    setNewJob(prev => ({ ...prev, duration: dur }));
    const startDate = newJob.job_date || getUAEToday();
    const currentDates = [...dayDates];
    if (currentDates.length === 0 || !currentDates[0]) {
      currentDates[0] = startDate;
    }
    while (currentDates.length < dur) {
      const lastDateStr = currentDates[currentDates.length - 1] || startDate;
      const nextDate = new Date(`${lastDateStr}T00:00:00Z`);
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      currentDates.push(nextDate.toISOString().split('T')[0]);
    }
    setDayDates(currentDates.slice(0, dur));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Detailed Validation Logic
    const missingFields: string[] = [];

    const emptyPrefixes = ['AE-', 'QA-', 'QAT-', 'QATAR-', 'KSA-', defaultJobPrefix];
    if (!newJob.id || emptyPrefixes.includes(newJob.id.trim())) missingFields.push("Job No.");
    if (!newJob.shipper_name || !newJob.shipper_name.trim()) missingFields.push("Shipper Name");
    if (!newJob.job_date) missingFields.push("Start Date");
    if (!newJob.location || !newJob.location.trim()) missingFields.push("Location Address");
    if (!newJob.duration || newJob.duration < 1) missingFields.push("Valid Duration (Min 1 day)");

    // Popup if mandatory fields are missing
    if (missingFields.length > 0) {
      alert(`Submission Failed. Please complete the following mandatory fields:\n\n• ${missingFields.join('\n• ')}`);
      return;
    }

    // Phone Validation
    if (newJob.shipper_phone) {
        const [code, ...numParts] = newJob.shipper_phone.split(' ');
        const number = numParts.join('');
        const country = countryCodes.find(c => c.code === code);
        
        if (country) {
            // Remove any non-digits to check actual length
            const cleanNumber = number.replace(/\D/g, '');
            if (cleanNumber.length !== country.digits) {
                alert(`Invalid phone number for ${country.name} (${country.code}). Number must be exactly ${country.digits} digits.`);
                return;
            }
        }
    }

    const finalDuration = newJob.duration || 1;
    let finalDayDates = [...dayDates];
    if (finalDuration === 1) {
      finalDayDates = [newJob.job_date];
    } else {
      if (finalDayDates.length !== finalDuration || finalDayDates[0] !== newJob.job_date) {
        finalDayDates[0] = newJob.job_date;
        while (finalDayDates.length < finalDuration) {
          const prev = new Date(`${finalDayDates[finalDayDates.length - 1] || newJob.job_date}T00:00:00Z`);
          prev.setUTCDate(prev.getUTCDate() + 1);
          finalDayDates.push(prev.toISOString().split('T')[0]);
        }
        finalDayDates = finalDayDates.slice(0, finalDuration);
      }
    }

    if (isEditingMode) {
        if (!isFullAdmin) {
          for (let i = 0; i < originalDayDates.length; i++) {
            const origDate = originalDayDates[i];
            if (origDate && origDate < today) {
              if (!finalDayDates[i] || finalDayDates[i] !== origDate) {
                setModalError(`Past completed job date (${origDate}) is locked and cannot be moved or removed. Please create a new schedule instead, or contact an Admin.`);
                return;
              }
            }
          }
        }
        onEditJob({ ...newJob, day_dates: finalDayDates } as Job, selectedJob?.id);
    } else {
        onAddJob({ ...newJob, title: newJob.id, day_dates: finalDayDates });
    }
    handleCloseModal();
  };

  const closeAllocationModal = () => {
    activeAllocationJobIdRef.current = null;
    allocationDirtyRef.current = false;
    setConfirmClearCrew(false);
    setShowAllocationModal(null);
  };

  const openAllocationEditor = (job: Job, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canManageSchedule) return;
    activeAllocationJobIdRef.current = job.id;
    allocationDirtyRef.current = false;
    setConfirmClearCrew(false);
    setShowAllocationModal(job);
    const normVehicles = Array.from(new Set((job.vehicles || []).map(v => normalizeResourceName(v)).filter(Boolean)));
    const normCrew = Array.from(new Set((job.writer_crew || []).map(c => normalizeResourceName(c)).filter(Boolean)));
    const normTL = normalizeResourceName(job.team_leader);
    const initialTrucks = normVehicles.filter(v => !/bus/i.test(v)).length;
    allocationBaselineRef.current = {
      team_leader: normTL,
      vehicles: normVehicles,
      writer_crew: normCrew
    };
    setEditAllocation({ 
      team_leader: normTL, 
      vehicles: normVehicles,
      writer_crew: normCrew,
      truck_qty: job.truck_qty !== undefined && job.truck_qty !== null ? job.truck_qty : Math.max(1, initialTrucks || 1)
    });
    setIsSavingAllocation(false);
    setExpandedSection(null);
    setLeaderSearchTerm('');
    setCrewSearchTerm('');

    // Refresh personnel & vehicles so newly added crew members are immediately visible
    if (onRefreshResources) {
      Promise.resolve(onRefreshResources()).catch(() => {});
    }

    // Fetch latest live allocation from Supabase so stale 10s-old snapshots cannot overwrite another user's recent edits
    void supabase
      .from('jobs')
      .select('team_leader, writer_crew, vehicles, vehicle, truck_qty')
      .eq('id', job.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error || !data) return;
        if (activeAllocationJobIdRef.current !== job.id || allocationDirtyRef.current) return;

        const parseArr = (raw: any): string[] => {
          if (Array.isArray(raw)) return raw;
          if (typeof raw === 'string' && raw.trim()) {
            const trimmed = raw.trim();
            if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
              return trimmed.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '').trim()).filter(Boolean);
            }
            return trimmed.split(',').map(s => s.trim()).filter(Boolean);
          }
          return [];
        };

        const liveCrew = Array.from(new Set(parseArr(data.writer_crew).map(normalizeResourceName).filter(Boolean)));
        const liveVehiclesRaw = Array.isArray(data.vehicles) && data.vehicles.length > 0
          ? data.vehicles
          : parseArr(data.vehicle);
        const liveVehicles = Array.from(new Set(liveVehiclesRaw.map(normalizeResourceName).filter(Boolean)));
        const liveTL = normalizeResourceName(data.team_leader);
        const liveTruckCount = liveVehicles.filter(v => !/bus/i.test(v)).length;

        allocationBaselineRef.current = {
          team_leader: liveTL,
          vehicles: liveVehicles,
          writer_crew: liveCrew
        };
        setShowAllocationModal(prev => (prev && prev.id === job.id
          ? { ...prev, team_leader: liveTL, writer_crew: liveCrew, vehicles: liveVehicles, truck_qty: data.truck_qty ?? prev.truck_qty }
          : prev
        ));
        setEditAllocation({
          team_leader: liveTL,
          vehicles: liveVehicles,
          writer_crew: liveCrew,
          truck_qty: data.truck_qty !== undefined && data.truck_qty !== null ? data.truck_qty : Math.max(1, liveTruckCount || 1)
        });
      });
  };

  const handleToggleJobLock = (jobId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleLock(jobId);
  };
  
  const handleDeleteJobClick = (jobId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onDeleteJob(jobId);
  };

  const handleUpdateAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showAllocationModal || isSavingAllocation) return;

    // Safeguard: prevent accidental clearing of all previously assigned crew members
    const hadCrewBefore = (showAllocationModal.writer_crew || []).map(normalizeResourceName).filter(Boolean).length > 0;
    if (hadCrewBefore && editAllocation.writer_crew.length === 0 && !confirmClearCrew) {
      setConfirmClearCrew(true);
      return;
    }

    setIsSavingAllocation(true);
    try {
      const result = await onUpdateAllocation(showAllocationModal.id, editAllocation, allocationBaselineRef.current);
      if (result !== false) {
        closeAllocationModal();
      }
    } finally {
      setIsSavingAllocation(false);
    }
  };

  const toggleCrewMember = (name: string) => {
    const cleanName = normalizeResourceName(name);
    if (!cleanName) return;
    allocationDirtyRef.current = true;
    setConfirmClearCrew(false);
    setEditAllocation(prev => {
      const exists = prev.writer_crew.some(n => resourceNamesMatch(n, cleanName));
      if (exists) {
        return { ...prev, writer_crew: prev.writer_crew.filter(n => !resourceNamesMatch(n, cleanName)) };
      } else {
        return { ...prev, writer_crew: [...prev.writer_crew, cleanName] };
      }
    });
  };

  const toggleVehicle = (name: string) => {
    const cleanName = normalizeResourceName(name);
    if (!cleanName) return;
    allocationDirtyRef.current = true;
    setEditAllocation(prev => {
      const exists = prev.vehicles.some(v => resourceNamesMatch(v, cleanName));
      const updatedVehicles = exists
        ? prev.vehicles.filter(v => !resourceNamesMatch(v, cleanName))
        : [...prev.vehicles, cleanName];
      const truckCount = updatedVehicles.filter(v => !/bus/i.test(v)).length;
      return { 
        ...prev, 
        vehicles: updatedVehicles,
        truck_qty: truckCount > 0 ? truckCount : (prev.truck_qty || 1)
      };
    });
  };

  const toggleSection = (section: 'leader' | 'crew') => {
    if (expandedSection === section) {
        setExpandedSection(null);
    } else {
        setExpandedSection(section);
    }
  };

  const handleDateInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const dateValue = e.target.value;
    if (dateValue) {
        const [year, month, day] = dateValue.split('-').map(Number);
        setCurrentDate(new Date(year, month - 1, day));
    }
  };
  
  const handlePrev = () => {
    setCurrentDate(prev => {
      if (viewMode === 'month') {
        return new Date(prev.getFullYear(), prev.getMonth() - 1, 1);
      }
      const newDate = new Date(prev);
      newDate.setDate(newDate.getDate() - 1);
      return newDate;
    });
  };

  const handleNext = () => {
    setCurrentDate(prev => {
      if (viewMode === 'month') {
        return new Date(prev.getFullYear(), prev.getMonth() + 1, 1);
      }
      const newDate = new Date(prev);
      newDate.setDate(newDate.getDate() + 1);
      return newDate;
    });
  };

  // Month View Component
  const MonthView = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    const firstDayOfWeek = firstDayOfMonth.getDay();
    const numDaysInMonth = lastDayOfMonth.getDate();

    const calendarDays: { day: number, isCurrentMonth: boolean, date: Date | null }[] = [];

    // Days from previous month
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = firstDayOfWeek; i > 0; i--) {
        calendarDays.push({ day: prevMonthLastDay - i + 1, isCurrentMonth: false, date: null });
    }

    // Days from current month
    for (let i = 1; i <= numDaysInMonth; i++) {
        calendarDays.push({ day: i, isCurrentMonth: true, date: new Date(year, month, i) });
    }

    // Days from next month
    while (calendarDays.length % 7 !== 0) {
        calendarDays.push({ day: calendarDays.length - numDaysInMonth - firstDayOfWeek + 1, isCurrentMonth: false, date: null });
    }

    const jobsForMonth = jobs.filter(job => {
        if (job.is_warehouse_activity || job.is_import_clearance || job.is_transporter) return false;
        if (job.status === JobStatus.REJECTED) return false;
        // Apply filter to month view as well if active (including Team Leader & Crew names)
        if (filter) {
            const q = filter.toLowerCase().trim();
            const match = job.id.toLowerCase().includes(q) ||
                          job.shipper_name.toLowerCase().includes(q) ||
                          (job.team_leader && job.team_leader.toLowerCase().includes(q)) ||
                          (Array.isArray(job.writer_crew) && job.writer_crew.some(c => c.toLowerCase().includes(q)));
            if (!match) return false;
        }
        
        // Parse job date string manually to avoid timezone issues
        const [jY, jM, jD] = (job.job_date || '').split('-').map(Number);
        return jY === year && (jM - 1) === month;
    });

    const handleDayClick = (day: number) => {
        setCurrentDate(new Date(year, month, day));
        setViewMode('list');
    };

    const localTodayStr = getLocalDateString(new Date(), activeBranch);

    return (
      <div className="flex flex-col">
        <div className="grid grid-cols-7 gap-px bg-slate-200 text-center text-xs font-bold text-slate-500">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <div key={day} className="py-3 bg-slate-50">{day}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 grid-rows-5 gap-px bg-slate-200 border-t-0">
          {calendarDays.map((day, index) => {
            // Filter jobs by matching day component
            const jobsForThisDay = day.isCurrentMonth ? jobsForMonth.filter(job => {
                const [,, jD] = (job.job_date || '').split('-').map(Number);
                return jD === day.day;
            }) : [];
            
            // Construct date string manually from day.date (which is local)
            const dayDateStr = day.date ? 
                `${day.date.getFullYear()}-${String(day.date.getMonth() + 1).padStart(2, '0')}-${String(day.date.getDate()).padStart(2, '0')}` 
                : '';
                
            const isToday = day.isCurrentMonth && dayDateStr === localTodayStr;
            const dayOfWeekName = day.date ? day.date.toLocaleDateString('en-US', { weekday: 'short' }) : '';

            return (
              <div
                key={index}
                className={`p-2 h-20 md:h-36 flex flex-col relative group transition-all ${
                  day.isCurrentMonth 
                    ? day.isCurrentMonth && hoveredJobCleanNo && jobsForThisDay.some(j => getCleanJobNo(j.id) === hoveredJobCleanNo)
                      ? 'bg-gradient-to-br from-indigo-50/70 to-indigo-50/10 ring-2 ring-indigo-500/80 ring-offset-1 z-10' 
                      : 'bg-white hover:bg-slate-50' 
                    : 'bg-slate-50/50'
                }`}
                onClick={() => day.isCurrentMonth && handleDayClick(day.day)}
              >
                <div className="flex items-center justify-between w-full">
                  <span className={`text-sm font-bold ${
                    isToday ? 'bg-blue-600 text-white rounded-full w-7 h-7 flex items-center justify-center shadow-sm' : 
                    day.isCurrentMonth ? 'text-slate-800' : 'text-slate-400'
                  }`}>
                    {day.day}
                  </span>
                  {day.isCurrentMonth && dayOfWeekName && (
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 group-hover:text-blue-600">
                      {dayOfWeekName}
                    </span>
                  )}
                </div>
                {day.isCurrentMonth && (
                  <div className="mt-1 space-y-1 overflow-y-auto custom-scrollbar flex-1 hidden md:block">
                    {jobsForThisDay.map(job => {
                      const isMulti = isMultiDayJob(job);
                      const cleanNo = getCleanJobNo(job.id);
                      const colors = getJobGroupColors(job.id);
                      const isHoveredGroup = hoveredJobCleanNo && hoveredJobCleanNo === cleanNo;
                      
                      const dayNum = getJobDayNumber(job.id);
                      const durationLabel = job.duration && job.duration > 1 ? ` (D${dayNum}/${job.duration})` : '';

                      return (
                        <div 
                          key={job.id} 
                          onMouseEnter={() => isMulti && setHoveredJobCleanNo(cleanNo)}
                          onMouseLeave={() => isMulti && setHoveredJobCleanNo(null)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedJob(job);
                          }}
                          className={`p-1.5 rounded-md text-[10px] font-bold truncate cursor-pointer transition-all border ${
                            isMulti 
                              ? `${colors.bg} ${colors.text} ${colors.border} border-l-4 ${colors.borderL} shadow-sm` 
                              : 'bg-blue-50 text-blue-800 border-blue-100 hover:bg-blue-100'
                          } ${isHoveredGroup ? 'ring-2 ring-indigo-500 scale-102 z-10 shadow-md font-black' : ''}`}
                          title={`${job.shipper_name}${isMulti ? ` - Day ${dayNum} of ${job.duration}` : ''}`}
                        >
                          <div className="flex items-center gap-1 overflow-hidden">
                            {isMulti && <span className="opacity-70 shrink-0">[{cleanNo}]</span>}
                            {job.priority === 'VVIP' && (
                              <span className="bg-purple-200/90 text-purple-950 font-black text-[7.5px] px-1 py-0.2 rounded shrink-0">
                                VVIP
                              </span>
                            )}
                            {(job.priority === 'VIP' || job.priority === 'HIGH') && (
                              <span className="bg-amber-200/90 text-amber-950 font-black text-[7.5px] px-1 py-0.2 rounded shrink-0">
                                VIP
                              </span>
                            )}
                            <span className="truncate">{job.shipper_name}</span>
                          </div>
                          {isMulti && <span className="text-[8px] opacity-80 block text-right font-black mt-0.5">{durationLabel}</span>}
                        </div>
                      );
                    })}
                  </div>
                )}
                {day.isCurrentMonth && jobsForThisDay.length > 0 && (
                   <div className="md:hidden mt-1 flex justify-center">
                     <span className="bg-blue-100 text-blue-700 text-[9px] font-bold px-1.5 py-0.5 rounded-full">{jobsForThisDay.length}</span>
                   </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Deduplicate & sort personnel so NO staff member is ever hidden by role changes or whitespace duplicates.
  // Team Leader picker prioritizes Team Leaders first (A-Z), then other staff (A-Z).
  // Crew picker prioritizes Writer Crew / Drivers first (A-Z), then Team Leaders (A-Z, badged TL).
  const teamLeaderPool = (() => {
    const map = new Map<string, Personnel>();
    for (const p of personnel) {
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

  const crewPool = (() => {
    const map = new Map<string, Personnel>();
    for (const p of personnel) {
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

  const normalizedLeaderQuery = leaderSearchTerm.trim().toLowerCase();
  const normalizedCrewQuery = crewSearchTerm.trim().toLowerCase();
  const teamLeaders = normalizedLeaderQuery
    ? teamLeaderPool.filter(p => p.name.toLowerCase().includes(normalizedLeaderQuery))
    : teamLeaderPool;
  const allCrew = normalizedCrewQuery
    ? crewPool.filter(p => p.name.toLowerCase().includes(normalizedCrewQuery))
    : crewPool;

  // Use normalized keys from the full deduplicated pool so role switches never create ghost blind spots
  const registeredPersonnelKeys = new Set(crewPool.map(p => normalizeResourceKey(p.name)).filter(Boolean));
  const ghostCrewNames = editAllocation.writer_crew.filter(name => {
    const key = normalizeResourceKey(name);
    return key && !registeredPersonnelKeys.has(key);
  });
  const isGhostTeamLeader = Boolean(
    editAllocation.team_leader &&
    !registeredPersonnelKeys.has(normalizeResourceKey(editAllocation.team_leader))
  );

  // Deduplicate vehicles by normalized name and identify legacy/unlisted assigned vehicles
  const dedupedVehicles = (() => {
    const map = new Map<string, Vehicle>();
    for (const v of vehicles) {
      const cleanName = normalizeResourceName(v.name);
      const key = normalizeResourceKey(cleanName);
      if (!key || map.has(key)) continue;
      map.set(key, { ...v, name: cleanName });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  })();
  const registeredVehicleKeys = new Set(dedupedVehicles.map(v => normalizeResourceKey(v.name)).filter(Boolean));
  const ghostVehicleNames = editAllocation.vehicles.filter(name => {
    const key = normalizeResourceKey(name);
    return key && !registeredVehicleKeys.has(key);
  });

  return (
    <div className="space-y-6 animate-in slide-in-from-bottom-2 duration-500">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 bg-white p-4 md:p-8 rounded-[2rem] shadow-sm border border-slate-200">
        <div className="flex-1 w-full translate-y-1">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 md:mb-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-slate-900 rounded-2xl flex items-center justify-center rotate-3 transform shadow-xl shadow-slate-200">
                  <Truck className="w-6 h-6 text-white -rotate-3" />
              </div>
              <div>
                  <h2 className="text-xl md:text-2xl font-black text-slate-800 tracking-tight uppercase">Job Allocation Board</h2>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Fleet & Crew Synchronization</p>
              </div>
            </div>

            {/* Quick Hub Switcher for Jobs Schedule */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl border border-slate-200 shadow-inner w-fit">
              {(['UAE', 'KSA', 'QATAR'] as BranchCode[]).map(b => {
                const isActive = (activeBranch || 'UAE') === b;
                const userAllowed = currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.SEMI_ADMIN || currentUser.employee_id === 'OPS-ADMIN-01'
                  ? ['UAE', 'KSA', 'QATAR']
                  : (currentUser.allowed_branches && currentUser.allowed_branches.length > 0
                      ? currentUser.allowed_branches
                      : [(currentUser.branch || 'UAE') as BranchCode]);
                const isAuth = userAllowed.includes(b);
                const prefix = b === 'KSA' ? 'KSA-' : b === 'QATAR' ? 'QATAR-' : 'AE-';

                return (
                  <button
                    key={b}
                    type="button"
                    disabled={!isAuth}
                    onClick={() => onSelectBranch && onSelectBranch(b)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all ${
                      isActive 
                        ? 'bg-white text-blue-700 shadow-md shadow-slate-200 border border-slate-200/80 scale-[1.02]' 
                        : isAuth 
                          ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60' 
                          : 'text-slate-400 opacity-40 cursor-not-allowed'
                    }`}
                    title={isAuth ? `Switch Jobs Schedule to ${b} Hub (${prefix})` : `Access to ${b} branch restricted`}
                  >
                    <span>{BRANCHES[b]?.flag}</span>
                    <span>{b}</span>
                    <span className={`text-[8px] font-mono px-1.5 py-0.5 rounded ${isActive ? 'bg-blue-50 text-blue-600 font-bold' : 'bg-slate-200/70 text-slate-500'}`}>
                      {prefix}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-4">
             <div className="flex gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-100">
                 <button
                   onClick={() => {
                     const hubTodayStr = getLocalDateString(new Date(), activeBranch);
                     const [ty, tm, td] = hubTodayStr.split('-').map(Number);
                     setCurrentDate(new Date(ty, tm - 1, td));
                   }}
                   className="flex-1 sm:flex-none px-4 py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-black uppercase tracking-widest text-slate-700 hover:bg-slate-50 transition-all shadow-sm"
                 >
                    Today
                  </button>
                 <div className="flex items-center gap-1">
                    <button onClick={handlePrev} className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-all text-slate-500 shadow-sm"><ChevronLeft className="w-4 h-4" /></button>
                    <button onClick={handleNext} className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-all text-slate-500 shadow-sm"><ChevronRight className="w-4 h-4" /></button>
                 </div>
             </div>
             
             <div className="flex flex-col sm:flex-row gap-4 flex-1">
                  {viewMode === 'month' ? (
                    <div className="px-5 py-2.5 bg-slate-50 border border-slate-100 rounded-xl flex items-center justify-center sm:justify-start">
                        <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight">
                            {currentDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
                        </h3>
                    </div>
                  ) : (
                    <div className="relative w-full sm:w-auto min-w-[220px]">
                        <div className="flex items-center gap-3 cursor-pointer bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 hover:bg-slate-100 transition-colors w-full sm:w-auto shadow-sm">
                            <CalendarIcon className="w-4 h-4 text-blue-600 shrink-0" />
                            <div className="flex flex-col text-left">
                                <span className="text-[10px] font-black text-blue-600 uppercase tracking-widest leading-none">
                                    {currentDate.toLocaleDateString('en-US', { weekday: 'long' })}
                                </span>
                                <span className="text-xs font-black text-slate-700 uppercase tracking-tight mt-0.5">
                                    {currentDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                </span>
                            </div>
                        </div>
                        <input 
                            id="schedule-date-picker"
                            type="date" 
                            value={selectedDate} 
                            onChange={handleDateInputChange}
                            className="absolute left-0 top-0 w-full h-full opacity-0 cursor-pointer"
                        />
                    </div>
                  )}
                <div className="flex bg-slate-100 p-1 rounded-xl w-full sm:w-auto">
                  <button onClick={() => setViewMode('list')} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${viewMode === 'list' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>List</button>
                  <button onClick={() => setViewMode('calendar')} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${viewMode === 'calendar' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Day</button>
                  <button onClick={() => setViewMode('month')} className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all ${viewMode === 'month' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>Month</button>
                </div>
             </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto shrink-0 border-t lg:border-t-0 pt-6 lg:pt-0">
          {viewMode !== 'month' && (
            <div className="relative w-full sm:w-56 group">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
              <input 
                type="text" 
                placeholder="Search..."
                className="pl-11 pr-5 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-blue-500/10 focus:border-blue-500 outline-none w-full transition-all"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          )}
          {viewMode !== 'month' && (
            <div className="relative">
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as any)}
                className={`px-3 py-3 rounded-xl border text-[10px] font-black uppercase tracking-wider outline-none cursor-pointer transition-all ${
                  priorityFilter === 'VVIP'
                    ? 'bg-purple-50 text-purple-900 border-purple-300 ring-2 ring-purple-400/20'
                    : priorityFilter === 'VIP'
                      ? 'bg-amber-50 text-amber-900 border-amber-300 ring-2 ring-amber-400/20'
                      : priorityFilter === 'Standard'
                        ? 'bg-blue-50 text-blue-900 border-blue-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
                title="Filter by Job Priority"
              >
                <option value="ALL">All Priorities</option>
                <option value="Standard">Standard</option>
                <option value="VIP">★ VIP</option>
                <option value="VVIP">★ VVIP</option>
              </select>
            </div>
          )}
          <button 
            onClick={handleOpenExportModal}
            className="flex items-center justify-center gap-2 bg-white border border-slate-200 text-slate-600 px-5 py-3 rounded-xl hover:bg-slate-50 transition-all font-black uppercase text-[9px] tracking-widest shadow-sm whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden xl:inline">Export</span> Report
          </button>
          <button 
            onClick={() => { 
              setIsEditingMode(false); 
              setSelectedJob(null);
              setDayDates([]);
              setNewJob(getInitialNewJobState(activeBranch));
              setShowModal(true); 
            }}
            className="flex items-center justify-center gap-2 bg-blue-600 text-white px-6 py-3 rounded-xl hover:bg-blue-700 transition-all font-black uppercase text-[9px] tracking-widest shadow-lg shadow-blue-100 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Submit Request
          </button>
        </div>
      </div>

      {/* Main Content (Table/Calendar) */}
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden relative group">
        {/* Scroll Indication for Mobile */}
        {viewMode === 'list' && (
          <div className="lg:hidden absolute top-4 right-4 z-10 flex items-center gap-1 bg-blue-600/90 text-white px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-tighter animate-pulse backdrop-blur-sm pointer-events-none shadow-lg">
              <ChevronRight className="w-2.5 h-2.5" /> Scroll Right
          </div>
        )}
        
        {viewMode === 'month' ? (
          <MonthView />
        ) : viewMode === 'calendar' ? (
          <div className="max-h-[70vh] overflow-y-auto custom-scrollbar">
             <div className="grid grid-cols-[80px_1fr] md:grid-cols-[120px_1fr] border-b bg-slate-50 text-slate-400 sticky top-0 z-10">
                <div className="p-4 text-[10px] font-bold uppercase tracking-widest text-center">Timing</div>
                <div className="p-4 text-[10px] font-bold uppercase tracking-widest px-8 flex items-center justify-between">
                   <span>Dispatch Operations</span>
                   <span className="text-xs font-black text-blue-600 bg-blue-50 px-3 py-1 rounded-lg border border-blue-100 flex items-center gap-1.5 shadow-sm">
                      <span className="font-extrabold text-blue-800">{currentDate.toLocaleDateString('en-US', { weekday: 'long' })},</span>
                      <span>{currentDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</span>
                   </span>
                </div>
             </div>
             {HOURS.map((hour) => {
               const hourJobs = filteredJobs.filter(j => j.job_time === hour);
               return (
                 <div key={hour} className="grid grid-cols-[80px_1fr] md:grid-cols-[120px_1fr] border-b last:border-0 group min-h-[160px]">
                    <div className="p-6 text-sm font-bold text-slate-300 text-center bg-slate-50/20 border-r border-slate-100">
                      {hour}
                    </div>
                    <div className="p-4 md:p-6 flex flex-wrap gap-6 items-start overflow-hidden">
                       {hourJobs.length === 0 && (
                         <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center text-slate-300 text-[10px] font-bold uppercase py-6">
                            Available Slot
                         </div>
                       )}
                       {hourJobs.map((job) => {
                         const requester = users.find(u => u.employee_id === job.requester_id);
                         const dayLabel = getJobDayLabel(job);
                         const isMulti = isMultiDayJob(job);
                         const cleanNo = getCleanJobNo(job.id);
                         const colors = getJobGroupColors(job.id);
                         const isHovered = hoveredJobCleanNo && hoveredJobCleanNo === cleanNo;

                         const cardClasses = `w-full md:min-w-[340px] md:max-w-sm rounded-2xl p-6 border shadow-sm hover:shadow-md transition-all relative group/job cursor-pointer shrink-0 ${
                           isMulti 
                             ? `${colors.bg} ${colors.border} border-l-4 ${colors.borderL}` 
                             : job.is_locked 
                               ? 'border-amber-200 bg-amber-50/10' 
                               : 'border-slate-200 bg-white'
                         } ${isHovered ? `ring-2 ${colors.ring} scale-102 shadow-lg z-10` : ''}`;

                         return (
                           <div 
                             key={job.id} 
                             onClick={() => setSelectedJob(job)} 
                             onMouseEnter={() => isMulti && setHoveredJobCleanNo(cleanNo)}
                             onMouseLeave={() => isMulti && setHoveredJobCleanNo(null)}
                             className={cardClasses}
                           >
                              <div className="flex justify-between items-start mb-4">
                                 <div>
                                    <div className="flex items-center gap-2 mb-1">
                                      <p className={`text-[10px] font-black uppercase tracking-widest ${isMulti ? colors.text : 'text-blue-600'}`}>ID: {getCleanJobNo(job.id)}</p>
                                      {job.priority && (
                                        <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-full border transition-all ${
                                          job.priority === 'VVIP'
                                            ? 'bg-purple-100 text-purple-900 border-purple-300 shadow-xs'
                                            : (job.priority === 'VIP' || job.priority === 'HIGH')
                                              ? 'bg-amber-100 text-amber-900 border-amber-300 shadow-xs'
                                              : 'bg-slate-100 text-slate-700 border-slate-200'
                                        }`}>
                                          {job.priority === 'VVIP' ? '★ VVIP' : (job.priority === 'VIP' || job.priority === 'HIGH') ? '★ VIP' : 'Standard'}
                                        </span>
                                      )}
                                      {/* Display date when searching globally */}
                                      {filter && <span className="text-[9px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{new Date(job.job_date).toLocaleDateString(undefined, {month:'numeric', day:'numeric'})}</span>}
                                      {dayLabel && (
                                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isMulti ? colors.badge : 'bg-violet-100 text-violet-700 border-violet-200'}`}>
                                            {dayLabel}
                                        </span>
                                      )}
                                      {job.is_locked && <Lock className="w-3 h-3 text-amber-500" />}
                                    </div>
                                    <h4 className="font-bold text-sm sm:text-base text-slate-800 leading-snug break-words">{job.shipper_name}</h4>
                                    <div className="flex items-center gap-1.5 mt-1">
                                      <User className="w-3 h-3 text-slate-400" />
                                      <span className="text-[10px] text-slate-500 font-bold">{requester ? requester.name : job.requester_id}</span>
                                    </div>
                                    <div className="mt-1.5">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (onUpdateJobConfirmation) {
                                            onUpdateJobConfirmation(job.id, !job.is_confirmed);
                                          }
                                        }}
                                        className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[8.5px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                          job.is_confirmed 
                                            ? 'bg-emerald-500 hover:bg-emerald-600 text-white border-emerald-600 shadow-sm' 
                                            : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                                        }`}
                                        title={
                                          true || currentUser.employee_id === job.requester_id
                                            ? "Toggle Confirmation"
                                            : `Only the creator can toggle confirmation`
                                        }
                                      >
                                        <span className={`w-1 h-1 rounded-full ${job.is_confirmed ? 'bg-white' : 'bg-slate-400'}`}></span>
                                        {job.is_confirmed ? 'Confirmed' : 'Not Confirmed'}
                                      </button>
                                    </div>
                                 </div>
                                 <div className="flex gap-2">
                                    {/* Action Buttons */}
                                    {canManageSchedule && (
                                      <>
                                        <button 
                                          onClick={(e) => handleToggleJobLock(job.id, e)}
                                          className={`p-1.5 rounded-lg transition-all ${job.is_locked ? 'text-amber-600 bg-amber-50' : 'text-slate-400 hover:bg-slate-100'}`}
                                        >
                                          {job.is_locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                                        </button>
                                        <button 
                                          onClick={(e) => openAllocationEditor(job, e)}
                                          className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 transition-all"
                                        >
                                          <Settings2 className="w-4 h-4" />
                                        </button>
                                      </>
                                    )}
                                    {!isOps106 && (
                                      <>
                                        {job.status === JobStatus.ACTIVE && (
                                          <button 
                                            onClick={(e) => handleEditClick(e, job)}
                                            className="p-1.5 hover:bg-blue-50 rounded-lg text-slate-400 hover:text-blue-600 transition-all"
                                            title="Edit Job Details"
                                          >
                                            <Edit2 className="w-4 h-4" />
                                          </button>
                                        )}
                                        <button 
                                          onClick={(e) => handleDeleteJobClick(job.id, e)} 
                                          className="p-1.5 hover:bg-rose-50 rounded-lg text-slate-300 hover:text-rose-500 transition-all opacity-100 lg:opacity-0 lg:group-hover/job:opacity-100"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      </>
                                    )}
                                 </div>
                              </div>
                              <div className="space-y-3 mb-4">
                                 {/* Job Details */}
                                 <div className="flex flex-col gap-1">
                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                                      <Users className="w-3 h-3" /> Crew Allocation
                                    </span>
                                    <div className="flex flex-col gap-0.5">
                                      <span className="text-xs font-bold text-slate-700">
                                        {job.team_leader ? `TL: ${job.team_leader}` : 'No TL assigned'}
                                      </span>
                                      {job.writer_crew && job.writer_crew.length > 0 && (
                                        <span className="text-[10px] text-slate-600 font-medium break-words whitespace-normal leading-snug">
                                          Crew ({job.writer_crew.length}): {job.writer_crew.join(', ')}
                                        </span>
                                      )}
                                    </div>
                                 </div>
                                 <div className="flex flex-col gap-1 pt-2 border-t border-slate-100">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                                        <Truck className="w-3 h-3" /> Fleet
                                      </span>
                                      {job.truck_qty !== undefined && job.truck_qty > 0 && (
                                        <span className="text-[9px] font-black bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded border border-blue-200">
                                          {job.truck_qty} {job.truck_qty === 1 ? 'Truck' : 'Trucks'}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[10px] text-slate-600 font-bold truncate">
                                      {job.vehicles && job.vehicles.length > 0 ? job.vehicles.join(', ') : 'No vehicle assigned'}
                                    </span>
                                 </div>
                              </div>

                              {/* Progressive Timeline Tracker for Multi-day jobs */}
                              {(() => {
                                const timeline = getJobTimelineData(job);
                                if (timeline && timeline.dates.length > 1) {
                                  return (
                                    <div className="mt-4 pt-3.5 border-t border-dashed border-slate-200">
                                      <div className="flex items-center justify-between mb-2">
                                        <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">Project Progress</span>
                                        <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${colors.badge}`}>
                                          Day {timeline.currentDay} of {timeline.total}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 w-full mt-3">
                                        {timeline.dates.map((d, dIdx) => {
                                          const dColors = getJobGroupColors(d.id);
                                          const isPast = d.dayNum < timeline.currentDay;
                                          const isFuture = d.dayNum > timeline.currentDay;
                                          const isCurr = d.isCurrent;
                                          return (
                                            <React.Fragment key={d.id}>
                                              {dIdx > 0 && (
                                                <div className={`flex-1 h-0.5 transition-all ${isPast || isCurr ? colors.line : 'bg-slate-200'}`} />
                                              )}
                                              <div 
                                                className="relative flex flex-col items-center cursor-pointer group/dot"
                                                title={`Day ${d.dayNum}: ${new Date(d.date).toLocaleDateString(undefined, {month:'short', day:'numeric'})}`}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  const dayJob = jobs.find(j => j.id === d.id);
                                                  if (dayJob) {
                                                    setSelectedJob(dayJob);
                                                    const [dy, dm, dd] = dayJob.job_date.split('-').map(Number);
                                                    setCurrentDate(new Date(dy, dm - 1, dd));
                                                  }
                                                }}
                                              >
                                                <div className={`w-4 h-4 rounded-full flex items-center justify-center border-2 transition-all ${
                                                  isCurr ? `${colors.line} border-white ring-2 ring-offset-1 ${colors.ring} scale-110 shadow-sm` :
                                                  isPast ? `${colors.line} border-transparent` :
                                                  'bg-white border-slate-300 hover:border-slate-400'
                                                }`}>
                                                  {isPast && <Check className="w-2.5 h-2.5 text-white" />}
                                                  {isCurr && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                                                </div>
                                                <span className={`text-[8px] font-black mt-1 ${isCurr ? 'text-slate-800' : 'text-slate-400'}`}>
                                                  D{d.dayNum}
                                                </span>
                                              </div>
                                            </React.Fragment>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              })()}

                              {job.last_edited_by && (
                                 <div className="mt-4 pt-3 border-t border-slate-50 text-[9px] text-slate-400 font-medium tracking-wide">
                                     Last edited by {job.last_edited_by} on {new Date(job.last_edited_at || 0).toLocaleString()}
                                 </div>
                              )}
                           </div>
                         )
                       })}
                    </div>
                 </div>
               );
             })}
          </div>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            {/* List View Table */}
            <table className="w-full text-left border-collapse min-w-[800px] lg:min-w-[1000px]">
               <thead>
                  <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                     <th className="p-6">Job No.</th>
                     <th className="p-6">Shipper / Location</th>
                     <th className="p-6">Shipment / Time</th>
                     <th className="p-6">Allocation Details</th>
                     <th className="p-6">Status</th>
                     <th className="p-6 text-center">Actions</th>
                  </tr>
               </thead>
               <tbody className="divide-y divide-slate-100">
                  {filteredJobs.map(job => {
                    const requester = users.find(u => u.employee_id === job.requester_id);
                    const dayLabel = getJobDayLabel(job);
                    const isMulti = isMultiDayJob(job);
                    const cleanNo = getCleanJobNo(job.id);
                    const colors = getJobGroupColors(job.id);
                    const isHovered = hoveredJobCleanNo && hoveredJobCleanNo === cleanNo;

                    return (
                      <tr 
                        key={job.id} 
                        onClick={() => setSelectedJob(job)} 
                        onMouseEnter={() => isMulti && setHoveredJobCleanNo(cleanNo)}
                        onMouseLeave={() => isMulti && setHoveredJobCleanNo(null)}
                        className={`transition-all group cursor-pointer ${
                          isMulti 
                            ? `${colors.bg} hover:bg-opacity-80` 
                            : job.is_locked 
                              ? 'bg-amber-50/5 hover:bg-slate-50/50' 
                              : 'hover:bg-slate-50/50'
                        } ${isHovered ? 'bg-indigo-50/50 ring-1 ring-inset ring-indigo-500' : ''}`}
                      >
                         <td className="p-6 text-sm font-bold text-blue-600 relative">
                            {isMulti && (
                              <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${colors.line}`} />
                            )}
                            <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                    <span className={isMulti ? colors.text : 'text-blue-600'}>{getCleanJobNo(job.id)}</span>
                                    {job.is_locked && <Lock className="w-3 h-3 text-amber-500" />}
                                    {job.priority && (
                                      <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-full border transition-all ${
                                        job.priority === 'VVIP'
                                          ? 'bg-purple-100 text-purple-900 border-purple-300'
                                          : (job.priority === 'VIP' || job.priority === 'HIGH')
                                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                                            : 'bg-slate-100 text-slate-700 border-slate-200'
                                      }`}>
                                        {job.priority === 'VVIP' ? '★ VVIP' : (job.priority === 'VIP' || job.priority === 'HIGH') ? '★ VIP' : 'Standard'}
                                      </span>
                                    )}
                                </div>
                                {dayLabel && (
                                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded border w-fit ${isMulti ? colors.badge : 'bg-violet-100 text-violet-700 border-violet-200'}`}>
                                        {dayLabel}
                                    </span>
                                )}
                            </div>
                         </td>
                         <td className="p-6">
                           <div className="flex flex-col">
                              <span className="text-sm font-bold text-slate-800">{job.shipper_name}</span>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-[10px] text-slate-400 font-medium uppercase break-words">{job.location}</span>
                                {job.shuttle === 'Yes' && <span className="text-[8px] font-bold bg-amber-50 text-amber-600 px-1.5 py-0.5 rounded border border-amber-100">Shuttle</span>}
                                {job.long_carry === 'Yes' && <span className="text-[8px] font-bold bg-amber-50 text-amber-600 px-1.5 py-0.5 rounded border border-amber-100">Long Carry</span>}
                              </div>
                              <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-slate-100">
                                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="text-[10px] text-slate-500 font-bold">{requester ? requester.name : job.requester_id}</span>
                              </div>
                              
                              {/* Progressive Timeline Tracker for Multi-day jobs */}
                              {isMulti && (
                                <div className="mt-2.5 bg-white/60 p-2.5 rounded-xl border border-slate-200/60 max-w-xs shadow-sm">
                                  <div className="flex items-center justify-between text-[8px] font-black uppercase tracking-wider text-slate-400 mb-1.5">
                                    <span>TIMELINE (Day {getJobDayNumber(job.id)} of {job.duration || '?'})</span>
                                    <span>{job.job_date}</span>
                                  </div>
                                  <div className="flex gap-1.5 mt-1">
                                    {Array.from({ length: job.duration || 1 }).map((_, i) => {
                                      const dNum = i + 1;
                                      const isCurr = dNum === getJobDayNumber(job.id);
                                      const isPassed = dNum < getJobDayNumber(job.id);
                                      return (
                                        <div 
                                          key={i} 
                                          className={`h-1 flex-1 rounded-full ${
                                            isCurr ? colors.line :
                                            isPassed ? 'bg-slate-400' :
                                            'bg-slate-200'
                                          }`} 
                                        />
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {job.last_edited_by && (
                                <div className="mt-1 text-[9px] text-slate-400 font-medium tracking-wide">
                                    Last edited by {job.last_edited_by} on {new Date(job.last_edited_at || 0).toLocaleString()}
                                </div>
                              )}
                           </div>
                         </td>
                         <td className="p-6">
                            <div className="flex flex-col gap-1">
                                <div className="flex items-start gap-2">
                                    <Package className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                    <div className="flex flex-col">
                                        <span className="text-xs font-bold text-slate-700">{job.shipment_details || 'N/A'}</span>
                                        <span className="text-[10px] text-slate-500 font-medium">{job.loading_type} / {job.volume_cbm || 0} CBM</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 border-t border-slate-50 pt-1 mt-1">
                                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="text-[10px] text-slate-500 font-bold">
                                        {filter ? <span className="text-blue-600 mr-1">{new Date(job.job_date).toLocaleDateString(undefined, {month:'short', day:'numeric'})} •</span> : null}
                                        {job.job_time}
                                    </span>
                                </div>
                            </div>
                         </td>
                         <td className="p-6">
                           <div className="flex flex-col gap-2">
                              <div className="flex items-start gap-1.5">
                                <User className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                <div className="flex flex-col">
                                  <span className="text-[10px] font-bold text-slate-700">
                                    {job.team_leader ? `Leader: ${job.team_leader}` : 'Unassigned'}
                                  </span>
                                  {job.writer_crew && job.writer_crew.length > 0 && (
                                    <span className="text-[10px] text-slate-600 font-medium leading-snug break-words whitespace-normal">
                                      Crew ({job.writer_crew.length}): {job.writer_crew.join(', ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-1.5 border-t border-slate-50 pt-1 mt-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <Truck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="text-[10px] text-slate-500 font-bold truncate">{job.vehicles?.join(', ') || 'No vehicle'}</span>
                                </div>
                                {job.truck_qty !== undefined && job.truck_qty > 0 && (
                                  <span className="text-[9px] font-black bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded border border-blue-200 shrink-0">
                                    {job.truck_qty} {job.truck_qty === 1 ? 'Truck' : 'Trucks'}
                                  </span>
                                )}
                              </div>
                           </div>
                         </td>
                         <td className="p-6">
                           <div className="flex flex-col items-start gap-1.5">
                             <span className={`px-3 py-1 rounded-full text-[9px] font-bold uppercase ${
                               job.status === JobStatus.ACTIVE ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                             }`}>
                               {job.status}
                             </span>
                             <button
                               onClick={(e) => {
                                 e.stopPropagation();
                                 if (onUpdateJobConfirmation) {
                                   onUpdateJobConfirmation(job.id, !job.is_confirmed);
                                 }
                               }}
                               className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border transition-all cursor-pointer ${
                                 job.is_confirmed 
                                   ? 'bg-emerald-500 hover:bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-100' 
                                   : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                               }`}
                               title={
                                 true || currentUser.employee_id === job.requester_id
                                   ? "Click to toggle confirmation status"
                                   : `Only creator can alter confirmation status`
                               }
                             >
                               <span className={`w-1.5 h-1.5 rounded-full ${job.is_confirmed ? 'bg-white' : 'bg-slate-400'}`}></span>
                               {job.is_confirmed ? 'Confirmed' : 'Not Confirmed'}
                             </button>
                           </div>
                         </td>
                         <td className="p-6">
                           <div className="flex items-center justify-center gap-2">
                             {canManageSchedule && (
                               <>
                                 <button 
                                   onClick={(e) => handleToggleJobLock(job.id, e)}
                                   className={`p-2 rounded-xl transition-all ${job.is_locked ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-400 hover:text-slate-600 hover:bg-slate-200'}`}
                                 >
                                   {job.is_locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                                 </button>
                                 <button 
                                   onClick={(e) => openAllocationEditor(job, e)}
                                   className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-all shadow-sm"
                                 >
                                    <Settings2 className="w-4 h-4" />
                                 </button>
                               </>
                             )}
                             {!isOps106 && (
                               <>
                                 {job.status === JobStatus.ACTIVE && (
                                    <button 
                                      onClick={(e) => handleEditClick(e, job)}
                                      className="p-2 bg-slate-100 hover:bg-blue-50 text-slate-400 hover:text-blue-600 rounded-xl transition-all shadow-sm"
                                      title="Edit Job Details"
                                    >
                                      <Edit2 className="w-4 h-4" />
                                    </button>
                                 )}
                                 <button 
                                   onClick={(e) => handleDeleteJobClick(job.id, e)}
                                   disabled={job.is_locked && !canManageSchedule}
                                   className={`p-2 rounded-xl transition-all ${job.is_locked && !canManageSchedule ? 'opacity-20 cursor-not-allowed' : 'bg-rose-50 text-rose-300 hover:text-rose-600 hover:bg-rose-100'}`}
                                 >
                                    <Trash2 className="w-4 h-4" />
                                 </button>
                               </>
                             )}
                           </div>
                         </td>
                      </tr>
                    )
                  })}
               </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedJob && !showModal && (
        <JobDetailModal
          job={selectedJob}
          onClose={() => setSelectedJob(null)}
          users={users}
          currentUser={currentUser}
        />
      )}

      {/* Export Report Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
           <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden p-6 space-y-5">
              <div className="text-center">
                 <div className="w-12 h-12 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-inner">
                    <Download className="w-6 h-6 text-blue-600" />
                 </div>
                 <h3 className="text-xl font-extrabold text-slate-800 tracking-tight">Export Job Schedule</h3>
                 <p className="text-xs text-slate-500 font-medium mt-1">
                    Select date range & filter by resource source or vendor
                 </p>
              </div>
              
              <div className="space-y-4">
                 {/* Date range inputs */}
                 <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                       <label className="text-[10px] font-bold uppercase text-slate-400 tracking-widest ml-1">From Date</label>
                       <input 
                          type="date" 
                          value={exportStartDate} 
                          onChange={(e) => setExportStartDate(e.target.value)}
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-1 focus:ring-blue-500 font-bold text-slate-700 text-xs"
                       />
                    </div>
                    <div className="space-y-1.5">
                       <label className="text-[10px] font-bold uppercase text-slate-400 tracking-widest ml-1">To Date</label>
                       <input 
                          type="date" 
                          value={exportEndDate} 
                          onChange={(e) => setExportEndDate(e.target.value)}
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-1 focus:ring-blue-500 font-bold text-slate-700 text-xs"
                       />
                    </div>
                 </div>

                 {/* Resource / Vendor Filter Type Selector */}
                 <div className="space-y-1.5">
                    <label className="text-[10px] font-bold uppercase text-slate-400 tracking-widest ml-1 flex items-center gap-1.5">
                       <Filter className="w-3 h-3 text-blue-600" />
                       Resource / Vendor Filter
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                       <button
                          type="button"
                          onClick={() => { setExportFilterType('ALL'); setExportSelectedVendor('ALL'); }}
                          className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${exportFilterType === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                       >
                          All Jobs
                       </button>
                       <button
                          type="button"
                          onClick={() => setExportFilterType('OUTSOURCE_ONLY')}
                          className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${exportFilterType === 'OUTSOURCE_ONLY' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                       >
                          Outsourced Only
                       </button>
                       <button
                          type="button"
                          onClick={() => { setExportFilterType('IN_HOUSE_ONLY'); setExportSelectedVendor('ALL'); }}
                          className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${exportFilterType === 'IN_HOUSE_ONLY' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                       >
                          In-House Only
                       </button>
                       <button
                          type="button"
                          onClick={() => setExportFilterType('SPECIFIC_VENDOR')}
                          className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${exportFilterType === 'SPECIFIC_VENDOR' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                       >
                          By Vendor Name
                       </button>
                    </div>
                 </div>

                 {/* Dropdown for specific vendor choice */}
                 {(exportFilterType === 'OUTSOURCE_ONLY' || exportFilterType === 'SPECIFIC_VENDOR' || availableVendors.length > 0) && (
                    <div className="space-y-1.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                       <label className="text-[10px] font-bold uppercase text-slate-500 tracking-widest ml-1 flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-amber-600" />
                          Select Outsource Vendor
                       </label>
                       <select
                          value={exportSelectedVendor}
                          onChange={(e) => setExportSelectedVendor(e.target.value)}
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-none font-bold text-slate-800 text-xs focus:ring-1 focus:ring-blue-500 shadow-sm"
                       >
                          <option value="ALL">-- All Outsource Vendors --</option>
                          {availableVendors.map(v => (
                             <option key={v} value={v}>{v}</option>
                          ))}
                       </select>
                    </div>
                 )}

                 {/* Filter preview status badge */}
                 <div className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold ${matchingExportJobs.length > 0 ? 'bg-blue-50/70 border-blue-200 text-blue-900' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                    <span>Matching Jobs Found:</span>
                    <span className={`px-2.5 py-1 rounded-lg font-black text-xs ${matchingExportJobs.length > 0 ? 'bg-blue-600 text-white' : 'bg-rose-600 text-white'}`}>
                       {matchingExportJobs.length} job(s)
                    </span>
                 </div>

                 {exportError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold animate-in fade-in">
                       {exportError}
                    </div>
                 )}

                 {exportSuccess && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-semibold animate-in fade-in">
                       {exportSuccess}
                    </div>
                 )}
              </div>

              <div className="flex gap-3 pt-2">
                 <button 
                    onClick={() => setShowExportModal(false)}
                    disabled={isExporting}
                    className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-200 transition-colors disabled:opacity-50"
                 >
                    Cancel
                 </button>
                 <button 
                    onClick={handleExportExcel}
                    disabled={matchingExportJobs.length === 0 || isExporting}
                    className={`flex-1 py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all shadow-lg flex items-center justify-center gap-2 ${matchingExportJobs.length > 0 && !isExporting ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-200' : 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'}`}
                 >
                    {isExporting ? (
                       <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Generating...</span>
                       </>
                    ) : (
                       <span>Download Excel</span>
                    )}
                 </button>
              </div>
           </div>
        </div>
      )}

      {/* Allocation Edit Modal */}
      {showAllocationModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
           <div className={`bg-white rounded-2xl sm:rounded-3xl w-full max-w-xl shadow-2xl animate-in zoom-in-95 duration-300 overflow-hidden flex flex-col my-auto ${expandedSection ? 'h-[90vh] sm:h-[85vh]' : 'max-h-[92vh]'}`}>
              <div className="p-5 sm:p-7 border-b bg-slate-900 flex justify-between items-center text-white shrink-0">
                 <div>
                   <h3 className="text-lg font-bold uppercase tracking-widest">Dispatch Allocation</h3>
                   <p className="text-[10px] font-medium opacity-75 uppercase tracking-tighter">
                     Job No: {getCleanJobNo(showAllocationModal.id)} • {activeBranch} Hub ({crewPool.length} Staff)
                   </p>
                 </div>
                 <div className="flex items-center gap-2">
                    {expandedSection && (
                        <button type="button" onClick={() => setExpandedSection(null)} className="p-2 hover:bg-white/10 rounded-xl transition-all" title="Collapse section">
                            <Minimize2 className="w-5 h-5" />
                        </button>
                    )}
                    <button type="button" onClick={closeAllocationModal} className="p-2 hover:bg-white/10 rounded-xl transition-all"><X className="w-5 h-5" /></button>
                 </div>
              </div>
              <form onSubmit={handleUpdateAllocation} className="p-5 sm:p-7 space-y-5 overflow-y-auto custom-scrollbar flex-1 flex flex-col">
                 
                 {/* Team Leader Section */}
                 <div className={`bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden transition-all duration-300 flex flex-col ${expandedSection === 'leader' ? 'flex-1 h-full min-h-[300px]' : ''} ${expandedSection === 'crew' ? 'hidden' : ''}`}>
                    <div className="p-3.5 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 bg-white sticky top-0 z-10">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                            <User className="w-4 h-4 text-slate-400" /> Assign Team Leader
                            <span className="text-[9px] font-bold text-slate-400 normal-case">({teamLeaders.length}/{teamLeaderPool.length})</span>
                        </label>
                        <div className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"/>
                                <input 
                                    className="bg-slate-100 rounded-lg pl-8 pr-7 py-1.5 text-xs font-bold outline-none w-44 sm:w-48 border border-transparent focus:border-blue-300 focus:bg-white focus:ring-2 focus:ring-blue-500/20 transition-all" 
                                    placeholder="Search all staff..." 
                                    value={leaderSearchTerm}
                                    onChange={e => setLeaderSearchTerm(e.target.value)}
                                />
                                {leaderSearchTerm && (
                                  <button type="button" onClick={() => setLeaderSearchTerm('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                            </div>
                            <button 
                                type="button"
                                onClick={() => toggleSection('leader')} 
                                className={`p-1.5 rounded-lg transition-all ${expandedSection === 'leader' ? 'bg-blue-100 text-blue-600' : 'hover:bg-slate-100 text-slate-400'}`}
                                title={expandedSection === 'leader' ? "Collapse View" : "Expand View"}
                            >
                                {expandedSection === 'leader' ? <Minimize2 className="w-4 h-4"/> : <Maximize2 className="w-4 h-4"/>}
                            </button>
                        </div>
                    </div>

                    {/* Pinned Selected Team Leader */}
                    {editAllocation.team_leader && (
                      <div className="px-3.5 py-2 bg-blue-50/80 border-b border-blue-100 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[9px] font-black uppercase tracking-wider text-blue-700 shrink-0">Selected TL:</span>
                          <span className="text-xs font-bold text-blue-900 truncate">{editAllocation.team_leader}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            allocationDirtyRef.current = true;
                            setEditAllocation(prev => ({ ...prev, team_leader: '' }));
                          }}
                          className="text-[10px] font-bold text-blue-600 hover:text-rose-600 px-2 py-0.5 rounded-md hover:bg-white transition-colors shrink-0"
                        >
                          Clear
                        </button>
                      </div>
                    )}

                    <div className={`p-2 overflow-y-auto custom-scrollbar grid grid-cols-1 gap-1.5 ${expandedSection === 'leader' ? 'flex-1' : 'max-h-36'}`}>
                       {teamLeaderPool.length === 0 && !isGhostTeamLeader && (
                         <p className="text-xs text-slate-400 p-4 text-center">
                           No staff registered under {activeBranch} Hub yet — add them in Fleet &amp; Crew.
                         </p>
                       )}
                       {teamLeaderPool.length > 0 && teamLeaders.length === 0 && !isGhostTeamLeader && (
                         <p className="text-xs text-slate-400 p-4 text-center">No staff matching "{leaderSearchTerm}".</p>
                       )}
                       {teamLeaders.map(tl => {
                         const isSelected = resourceNamesMatch(editAllocation.team_leader, tl.name);
                         const isNonTLRole = tl.type !== 'Team Leader';
                         return (
                           <button
                             key={tl.id}
                             type="button"
                             onClick={() => {
                               allocationDirtyRef.current = true;
                               setEditAllocation(prev => ({
                                 ...prev,
                                 team_leader: isSelected ? '' : normalizeResourceName(tl.name)
                               }));
                             }}
                             className={`px-3.5 py-2.5 rounded-xl border text-[11px] font-bold transition-all text-left flex justify-between items-center ${
                               isSelected
                                 ? 'bg-blue-600 border-blue-600 text-white shadow-md'
                                 : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                             }`}
                           >
                             <div className="flex flex-col min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="truncate text-xs sm:text-sm">{tl.name}</span>
                                  {isNonTLRole && (
                                    <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${isSelected ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                      {tl.type}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <div className={`w-1.5 h-1.5 rounded-full ${tl.status === 'Available' ? 'bg-emerald-500' : 'bg-rose-500'}`}></div>
                                  <span className={`text-[9px] uppercase tracking-tighter ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                                    {tl.status}
                                  </span>
                                </div>
                             </div>
                             {isSelected && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                           </button>
                         );
                       })}
                       {isGhostTeamLeader && (
                         <button
                           type="button"
                           onClick={() => {
                             allocationDirtyRef.current = true;
                             setEditAllocation(prev => ({ ...prev, team_leader: '' }));
                           }}
                           className="px-3.5 py-2.5 rounded-xl border text-[11px] font-bold transition-all text-left flex justify-between items-center bg-amber-600 border-amber-600 text-white shadow-md hover:bg-amber-700"
                           title="This Team Leader is currently assigned to this job but is not in the active Fleet & Crew list. Click to clear."
                         >
                           <div className="flex flex-col min-w-0">
                              <span className="truncate pr-2 text-sm">{editAllocation.team_leader}</span>
                              <span className="text-[9px] uppercase tracking-tighter text-amber-100">
                                Currently Assigned • Not in Active Pool (Click to Clear)
                              </span>
                           </div>
                           <CheckCircle2 className="w-5 h-5 shrink-0" />
                         </button>
                       )}
                    </div>
                 </div>

                 {/* Crew Section */}
                 <div className={`bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden transition-all duration-300 flex flex-col ${expandedSection === 'crew' ? 'flex-1 h-full min-h-[300px]' : ''} ${expandedSection === 'leader' ? 'hidden' : ''}`}>
                    <div className="p-3.5 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 bg-white sticky top-0 z-10">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                            <Users className="w-4 h-4 text-slate-400" /> Assign Crew Members
                            <span className="text-[9px] font-bold text-slate-400 normal-case">({allCrew.length}/{crewPool.length})</span>
                        </label>
                        <div className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"/>
                                <input 
                                    className="bg-slate-100 rounded-lg pl-8 pr-7 py-1.5 text-xs font-bold outline-none w-44 sm:w-48 border border-transparent focus:border-blue-300 focus:bg-white focus:ring-2 focus:ring-blue-500/20 transition-all" 
                                    placeholder="Search crew name..." 
                                    value={crewSearchTerm}
                                    onChange={e => setCrewSearchTerm(e.target.value)}
                                />
                                {crewSearchTerm && (
                                  <button type="button" onClick={() => setCrewSearchTerm('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                            </div>
                            <button 
                                type="button"
                                onClick={() => toggleSection('crew')} 
                                className={`p-1.5 rounded-lg transition-all ${expandedSection === 'crew' ? 'bg-blue-100 text-blue-600' : 'hover:bg-slate-100 text-slate-400'}`}
                                title={expandedSection === 'crew' ? "Collapse View" : "Expand View"}
                            >
                                {expandedSection === 'crew' ? <Minimize2 className="w-4 h-4"/> : <Maximize2 className="w-4 h-4"/>}
                            </button>
                        </div>
                    </div>

                    {/* Pinned Selected Crew Members Bar (Always Visible Without Scrolling) */}
                    {editAllocation.writer_crew.length > 0 && (
                      <div className="px-3.5 py-2.5 bg-blue-50/80 border-b border-blue-100 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-black uppercase tracking-wider text-blue-700">
                            Assigned Crew ({editAllocation.writer_crew.length} Selected)
                          </span>
                          <span className="text-[9px] text-blue-500 font-semibold">Click × to remove</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto custom-scrollbar">
                          {editAllocation.writer_crew.map(name => (
                            <span
                              key={`chip-${name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-bold shadow-xs"
                            >
                              <span>{name}</span>
                              <button
                                type="button"
                                onClick={() => toggleCrewMember(name)}
                                className="hover:bg-blue-700 rounded p-0.5 transition-colors"
                                title={`Remove ${name}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className={`p-2 overflow-y-auto custom-scrollbar grid grid-cols-2 gap-2 ${expandedSection === 'crew' ? 'flex-1 auto-rows-min' : 'max-h-52'}`}>
                      {crewPool.length === 0 && ghostCrewNames.length === 0 && (
                        <p className="text-xs text-slate-400 p-4 col-span-2 text-center">
                          No crew registered under {activeBranch} Hub yet — add them in Fleet &amp; Crew.
                        </p>
                      )}
                      {crewPool.length > 0 && allCrew.length === 0 && ghostCrewNames.length === 0 && (
                        <p className="text-xs text-slate-400 p-4 col-span-2 text-center">
                          No crew matching "{crewSearchTerm}".
                        </p>
                      )}
                      {allCrew.map(crew => {
                        const isSelected = editAllocation.writer_crew.some(n => resourceNamesMatch(n, crew.name));
                        const isTLRole = crew.type === 'Team Leader';
                        return (
                          <button
                            key={crew.id}
                            type="button"
                            onClick={() => toggleCrewMember(crew.name)}
                            className={`px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all text-left flex justify-between items-center group relative ${
                              isSelected
                                ? 'bg-blue-600 border-blue-600 text-white shadow-md'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex flex-col min-w-0">
                               <div className="flex items-center gap-1 min-w-0">
                                 <span className="truncate">{crew.name}</span>
                                 {isTLRole && (
                                   <span className={`text-[7.5px] font-black uppercase px-1 py-0.2 rounded shrink-0 ${isSelected ? 'bg-blue-500 text-white' : 'bg-indigo-50 text-indigo-600 border border-indigo-200'}`}>
                                     TL
                                   </span>
                                 )}
                               </div>
                               <div className="flex items-center gap-1.5 mt-0.5">
                                 <div className={`w-1.5 h-1.5 rounded-full ${crew.status === 'Available' ? 'bg-emerald-500' : 'bg-rose-500'}`}></div>
                                 <span className={`text-[8px] uppercase tracking-tighter truncate ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                                   {crew.status}
                                 </span>
                               </div>
                            </div>
                            {isSelected && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                          </button>
                        );
                      })}
                      
                      {/* Render legacy/removed crew members (assigned names not found in the active personnel table) */}
                      {ghostCrewNames.filter(name => !normalizedCrewQuery || name.toLowerCase().includes(normalizedCrewQuery)).map(ghostName => (
                        <button
                          key={`ghost-${ghostName}`}
                          type="button"
                          onClick={() => toggleCrewMember(ghostName)}
                          className="px-3 py-2.5 rounded-xl border text-[11px] font-bold transition-all text-left flex justify-between items-center group relative bg-amber-600 border-amber-600 text-white shadow-md hover:bg-amber-700 hover:border-amber-700"
                          title="This crew member is assigned to this job, but is currently not in the active Fleet & Crew pool (e.g., deleted or renamed). Click only if you want to unassign them."
                        >
                          <div className="flex flex-col min-w-0">
                             <span className="truncate pr-2">{ghostName}</span>
                             <div className="flex items-center gap-1.5 mt-0.5">
                               <div className="w-1.5 h-1.5 rounded-full bg-amber-300"></div>
                               <span className="text-[8px] uppercase tracking-tighter truncate text-amber-100">
                                 Legacy / Not in Pool (Click to Unassign)
                               </span>
                             </div>
                          </div>
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        </button>
                      ))}
                    </div>
                 </div>

                 {/* Fleet Section (Hidden when expanded) */}
                 {!expandedSection && (
                     <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                            <Truck className="w-4 h-4 text-slate-400" /> Fleet Assignment
                          </label>
                          <div className="flex items-center gap-2 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200">
                           <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Truck Qty:</span>
                           <div className="flex items-center gap-1.5">
                             <button
                               type="button"
                               onClick={() => {
                                 allocationDirtyRef.current = true;
                                 setEditAllocation(prev => ({ ...prev, truck_qty: Math.max(1, (prev.truck_qty || 1) - 1) }));
                               }}
                               className="w-5 h-5 flex items-center justify-center rounded-md bg-white border border-slate-200 text-slate-600 font-black text-xs hover:bg-slate-100 transition-all"
                             >
                               -
                             </button>
                             <span className="w-5 text-center text-xs font-black text-blue-600">
                               {editAllocation.truck_qty || 1}
                             </span>
                             <button
                               type="button"
                               onClick={() => {
                                 allocationDirtyRef.current = true;
                                 setEditAllocation(prev => ({ ...prev, truck_qty: (prev.truck_qty || 1) + 1 }));
                               }}
                               className="w-5 h-5 flex items-center justify-center rounded-md bg-white border border-slate-200 text-slate-600 font-black text-xs hover:bg-slate-100 transition-all"
                             >
                               +
                             </button>
                           </div>
                         </div>
                      </div>

                        <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto custom-scrollbar p-1">
                          {dedupedVehicles.map(v => {
                            const isSelected = editAllocation.vehicles.some(vn => resourceNamesMatch(vn, v.name));
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => toggleVehicle(v.name)}
                                className={`px-4 py-3 rounded-xl border text-[11px] font-bold transition-all text-left flex justify-between items-center ${
                                  isSelected
                                    ? 'bg-blue-600 border-blue-600 text-white shadow-md'
                                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                                }`}
                              >
                                <div className="flex flex-col min-w-0">
                                   <span className="truncate pr-2">{v.name}</span>
                                   <span className={`text-[8px] uppercase tracking-tighter ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>{v.plate}</span>
                                </div>
                                {isSelected && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                              </button>
                            );
                          })}

                          {/* Render legacy/removed vehicles (assigned vehicles not found in the active vehicles table) */}
                          {ghostVehicleNames.map(ghostName => (
                            <button
                              key={`ghost-vehicle-${ghostName}`}
                              type="button"
                              onClick={() => toggleVehicle(ghostName)}
                              className="px-4 py-3 rounded-xl border text-[11px] font-bold transition-all text-left flex justify-between items-center bg-amber-600 border-amber-600 text-white shadow-md hover:bg-amber-700 hover:border-amber-700"
                              title="This vehicle is assigned to this job, but is currently not in the active Fleet database. Click only if you want to unassign it."
                            >
                              <div className="flex flex-col min-w-0">
                                 <span className="truncate pr-2">{ghostName}</span>
                                 <span className="text-[8px] uppercase tracking-tighter text-amber-100">
                                   Legacy / Not in Pool (Click to Unassign)
                                 </span>
                              </div>
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                            </button>
                          ))}
                        </div>
                     </div>
                 )}

                 {/* Crew Clear Safeguard Warning */}
                 {confirmClearCrew && (
                   <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-start gap-2.5 animate-in fade-in">
                     <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                     <div className="space-y-1">
                       <p className="font-bold">All previously assigned crew members were removed.</p>
                       <p className="text-[11px] text-amber-800">
                         Click <span className="font-black">Confirm Clear &amp; Save</span> below if you intend to leave this job with 0 crew members, or re-select crew above.
                       </p>
                     </div>
                   </div>
                 )}
                 
                 <div className="pt-4 flex gap-4 shrink-0 mt-auto">
                   <button type="button" disabled={isSavingAllocation} onClick={closeAllocationModal} className="flex-1 py-4 font-bold text-slate-400 hover:text-slate-600 text-[11px] uppercase tracking-widest disabled:opacity-50">Discard</button>
                   <button
                     type="submit"
                     disabled={isSavingAllocation}
                     className={`flex-1 py-4 font-bold text-white rounded-xl shadow-lg transition-all text-[11px] uppercase tracking-widest disabled:opacity-60 flex items-center justify-center gap-2 ${
                       confirmClearCrew
                         ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-200'
                         : 'bg-blue-600 hover:bg-blue-700 shadow-blue-200'
                     }`}
                   >
                     {isSavingAllocation && <Loader2 className="w-4 h-4 animate-spin" />}
                     {isSavingAllocation ? 'Saving...' : confirmClearCrew ? 'Confirm Clear & Save' : 'Finalize Allocation'}
                   </button>
                 </div>
              </form>
           </div>
        </div>
      )}

      {/* New/Edit Job Modal */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
          <div className={`bg-white rounded-2xl md:rounded-[2rem] w-full shadow-2xl animate-in zoom-in-95 duration-300 flex flex-col max-h-[96vh] md:max-h-[92vh] h-full md:h-auto border border-slate-200 overflow-hidden transition-all ease-in-out my-auto ${isModalExpanded ? 'max-w-6xl' : 'max-w-3xl'}`}>
            <div className="p-4 sm:p-6 md:p-8 border-b flex justify-between items-center bg-white shrink-0">
               <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-slate-900 rounded-xl flex items-center justify-center rotate-45 transform">
                    <span className="text-white font-black text-lg -rotate-45">W</span>
                  </div>
                  <h3 className="text-lg md:text-xl font-bold text-slate-800 tracking-tight uppercase">
                    {isEditingMode ? 'Edit Job Details' : 'Submit Allocation Request'}
                  </h3>
               </div>
               <div className="flex items-center gap-2">
                <button type="button" onClick={() => setIsModalExpanded(!isModalExpanded)} className="hidden md:block p-2 hover:bg-slate-100 rounded-xl transition-all text-slate-400" title={isModalExpanded ? "Collapse" : "Expand"}>
                  {isModalExpanded ? <Minimize className="w-6 h-6" /> : <Maximize className="w-6 h-6" />}
                </button>
                <button type="button" onClick={handleCloseModal} className="p-2 hover:bg-slate-100 rounded-xl transition-all text-slate-400"><X className="w-6 h-6" /></button>
               </div>
            </div>
            
            <form onSubmit={handleSubmit} className="p-4 sm:p-6 md:p-8 overflow-y-auto custom-scrollbar space-y-8 md:space-y-10">
              {modalError && (
                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 text-rose-700 text-xs font-bold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{modalError}</span>
                </div>
              )}
              
              {/* Section 1: Operational Basics */}
              <section>
                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600 border border-blue-100">
                        <Briefcase className="w-4 h-4" /> 
                    </div>
                    <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">Operational Basics</h4>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Branch / Operations Hub Selector */}
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-blue-600" />
                        <span>Branch / Operations Hub *</span>
                      </span>
                      <span className="text-[9px] font-bold text-slate-500">
                        Prefix: <strong className="text-blue-600 font-mono">{getBranchJobPrefix(newJob.branch || activeBranch)}</strong> | Phone: <strong className="text-emerald-600 font-mono">{getBranchPhoneCode(newJob.branch || activeBranch)}</strong>
                      </span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                      {(['UAE', 'KSA', 'QATAR'] as BranchCode[]).map(b => {
                        const isSelected = (newJob.branch || activeBranch) === b;
                        const branchPrefix = getBranchJobPrefix(b);
                        const phoneCode = getBranchPhoneCode(b);
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => handleModalBranchChange(b)}
                            className={`p-3 rounded-xl border-2 flex items-center justify-between transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-blue-50/90 border-blue-600 text-blue-950 shadow-sm ring-1 ring-blue-500/20'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="text-lg">{BRANCHES[b]?.flag}</span>
                              <div className="text-left">
                                <p className="text-xs font-black leading-none">{b} Branch</p>
                                <p className="text-[9px] font-mono text-slate-400 mt-0.5">{branchPrefix} • {phoneCode}</p>
                              </div>
                            </div>
                            {isSelected && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                    {isEditingMode && (newJob.branch || activeBranch) !== activeBranch && (
                      <div className="mt-2 p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs font-bold text-amber-800">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          Changing branch will move this job to the {newJob.branch} Hub and remove it from the {activeBranch} schedule view.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Job No. *</label>
                    <div className="relative">
                        <input 
                            required 
                            type="text" 
                            className={`w-full px-5 py-3.5 pr-12 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none`}
                            value={newJob.id} 
                            onChange={e => setNewJob({...newJob, id: e.target.value})} 
                            placeholder={`${getBranchJobPrefix(newJob.branch || activeBranch)}XXXX`} 
                        />
                        <button 
                            type="button" 
                            onClick={generateUniqueId}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                            title="Generate Unique ID"
                        >
                            <RefreshCw className="w-4 h-4" />
                        </button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Shipper Name *</label>
                    <input required type="text" className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newJob.shipper_name} onChange={e => setNewJob({...newJob, shipper_name: e.target.value})} />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span>Start Date *</span>
                        {isStartDateLocked && (
                          <span className="inline-flex items-center gap-1 text-[8.5px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                            <Lock className="w-2.5 h-2.5" /> Past Locked
                          </span>
                        )}
                        {isStartDatePast && isFullAdmin && (
                          <span className="inline-flex items-center gap-1 text-[8.5px] font-black uppercase px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200">
                            Admin Override
                          </span>
                        )}
                      </span>
                      {newJob.job_date && (
                        <span className="text-blue-600 font-extrabold text-[9px] bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                          {new Date(`${newJob.job_date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}
                        </span>
                      )}
                    </label>
                    <input
                      required
                      type="date"
                      disabled={isStartDateLocked}
                      className={`w-full px-5 py-3.5 border rounded-xl text-sm font-bold outline-none ${
                        isStartDateLocked
                          ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                          : 'bg-slate-50 border-slate-200 focus:ring-1 focus:ring-blue-500'
                      }`}
                      value={newJob.job_date}
                      onChange={e => handleStartDateChange(e.target.value)}
                    />
                    {isStartDateLocked && (
                      <p className="text-[10px] font-semibold text-amber-700 ml-1">
                        Past job dates are locked to preserve history. Create a new schedule to book a future date.
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-blue-600" />
                        <span>Job Priority *</span>
                      </span>
                      <span className={`text-[8.5px] font-black uppercase px-2 py-0.5 rounded-full border transition-all ${
                        newJob.priority === 'VVIP'
                          ? 'bg-purple-100 text-purple-900 border-purple-300'
                          : newJob.priority === 'VIP'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        {newJob.priority === 'VVIP' ? '★ VVIP Protocol' : newJob.priority === 'VIP' ? '★ VIP Handling' : 'Standard'}
                      </span>
                    </label>
                    <select 
                      className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none cursor-pointer"
                      value={newJob.priority === 'VVIP' ? 'VVIP' : (newJob.priority === 'VIP' || newJob.priority === 'HIGH') ? 'VIP' : (newJob.priority || 'Standard')} 
                      onChange={e => setNewJob({...newJob, priority: e.target.value as Priority})}
                    >
                      <option value="Standard">Standard</option>
                      <option value="VIP">VIP</option>
                      <option value="VVIP">VVIP</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Duration (Days)</label>
                      <input 
                        required 
                        type="number" 
                        min={lockedPastDaysCount > 0 ? lockedPastDaysCount : 1}
                        max="30"
                        className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                        value={newJob.duration || 1} 
                        onChange={e => handleDurationChange(parseInt(e.target.value) || 1)} 
                      />
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Timing</label>
                        <select className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newJob.job_time} onChange={e => setNewJob({...newJob, job_time: e.target.value})}>
                        {HOURS.map(h => <option key={h} value={h}>{h}</option>)}
                        </select>
                    </div>
                  </div>
                  
                  {newJob.duration && newJob.duration > 1 && (
                    <div className="col-span-1 md:col-span-2 mt-4 p-5 bg-blue-50/60 border border-blue-100 rounded-2xl space-y-4">
                      <div className="flex items-center gap-2">
                        <CalendarIcon className="w-4 h-4 text-blue-600" />
                        <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Multi-day Schedule Planner</h5>
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Specify/adjust the execution date for each day of the job below. 
                        If you move any upcoming day, subsequent upcoming days will automatically be shifted. Past dates remain locked for non-Admins.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {Array.from({ length: newJob.duration }).map((_, index) => {
                          const dayNum = index + 1;
                          const isPastDayLocked = isEditingMode && !isFullAdmin && Boolean(originalDayDates[index] && originalDayDates[index] < today);
                          return (
                            <div key={index} className="space-y-1.5 bg-white p-3 rounded-xl border border-slate-200">
                              <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center justify-between">
                                <span>
                                  Day {dayNum} Date
                                  {dayDates[index] && (
                                    <span className="text-blue-600 font-extrabold ml-1.5 normal-case">
                                      ({new Date(`${dayDates[index]}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })})
                                    </span>
                                  )}
                                </span>
                                {isPastDayLocked ? (
                                  <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 font-extrabold px-1.5 py-0.5 rounded text-[8px]">
                                    <Lock className="w-2.5 h-2.5" /> Locked
                                  </span>
                                ) : (
                                  <span className="bg-blue-100 text-blue-700 font-extrabold px-1.5 py-0.5 rounded text-[8px]">Tag</span>
                                )}
                              </label>
                              <input 
                                required
                                type="date"
                                disabled={isPastDayLocked}
                                className={`w-full px-3 py-2 border rounded-lg text-xs font-bold outline-none ${
                                  isPastDayLocked
                                    ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                                    : 'bg-slate-50 border-slate-200 focus:ring-1 focus:ring-blue-500'
                                }`}
                                value={dayDates[index] || ''}
                                onChange={(e) => {
                                  if (isPastDayLocked) return;
                                  setModalError(null);
                                  const oldVal = dayDates[index];
                                  const newVal = e.target.value;
                                  if (oldVal && newVal) {
                                    const oldDateObj = new Date(`${oldVal}T00:00:00Z`);
                                    const newDateObj = new Date(`${newVal}T00:00:00Z`);
                                    const diffMs = newDateObj.getTime() - oldDateObj.getTime();
                                    
                                    const updatedDates = [...dayDates];
                                    updatedDates[index] = newVal;
                                    
                                    // Shift subsequent non-locked days by the same difference
                                    for (let j = index + 1; j < updatedDates.length; j++) {
                                      if (isEditingMode && !isFullAdmin && originalDayDates[j] && originalDayDates[j] < today) {
                                        updatedDates[j] = originalDayDates[j];
                                        continue;
                                      }
                                      if (updatedDates[j]) {
                                        const subDateObj = new Date(`${updatedDates[j]}T00:00:00Z`);
                                        const shiftedDateObj = new Date(subDateObj.getTime() + diffMs);
                                        updatedDates[j] = shiftedDateObj.toISOString().split('T')[0];
                                      }
                                    }
                                    
                                    setDayDates(updatedDates);
                                    
                                    // If it's Day 1 (index === 0), also update newJob.job_date
                                    if (index === 0) {
                                      setNewJob(prev => ({ ...prev, job_date: newVal }));
                                    }
                                  } else {
                                    const updatedDates = [...dayDates];
                                    updatedDates[index] = newVal;
                                    setDayDates(updatedDates);
                                    if (index === 0) {
                                      setNewJob(prev => ({ ...prev, job_date: newVal }));
                                    }
                                  }
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Section 2: Contact & Location */}
              <section>
                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600 border border-emerald-100">
                        <MapPin className="w-4 h-4" /> 
                    </div>
                    <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">Contact & Location</h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                   <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-2"><Phone className="w-3 h-3"/> Shipper Phone</label>
                    <div className="flex">
                      <select 
                        className="w-1/3 px-3 py-3.5 bg-slate-50 border border-r-0 border-slate-200 rounded-l-xl text-xs font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none"
                        value={newJob.shipper_phone?.split(' ')[0] || getBranchPhoneCode(newJob.branch || activeBranch)}
                        onChange={e => {
                          const numberPart = newJob.shipper_phone?.split(' ')[1] || '';
                          setNewJob({ ...newJob, shipper_phone: `${e.target.value} ${numberPart}` });
                        }}
                      >
                        {countryCodes.map(c => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                      </select>
                      <input 
                        type="tel"
                        className="w-2/3 px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-r-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                        value={newJob.shipper_phone?.split(' ')[1] || ''}
                        onChange={e => {
                          const prefixPart = newJob.shipper_phone?.split(' ')[0] || getBranchPhoneCode(newJob.branch || activeBranch);
                          const val = e.target.value.replace(/\D/g, '');
                          setNewJob({ ...newJob, shipper_phone: `${prefixPart} ${val}` });
                        }}
                        placeholder={`Req: ${countryCodes.find(c => c.code === (newJob.shipper_phone?.split(' ')[0] || getBranchPhoneCode(newJob.branch || activeBranch)))?.digits || 8} digits`}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-2"><Mail className="w-3 h-3"/> Client Email</label>
                    <input type="email" className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newJob.client_email} onChange={e => setNewJob({...newJob, client_email: e.target.value})} placeholder="client@example.com" />
                  </div>
                  <div className="md:col-span-2 space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Location Address *</label>
                    <input 
                      required 
                      type="text" 
                      className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                      value={newJob.location} 
                      onChange={(e) => setNewJob({ ...newJob, location: e.target.value })}
                      autoComplete="off"
                      placeholder="e.g. Villa 12, Springs 4, Dubai"
                    />
                  </div>
                </div>
              </section>

              {/* Section 3: Shipment Specs */}
              <section>
                 <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-600 border border-indigo-100">
                        <Truck className="w-4 h-4" /> 
                    </div>
                    <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">Shipment Specifications</h4>
                </div>

                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-6">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Shipment Details</label>
                        <select className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newJob.shipment_details} onChange={e => setNewJob({...newJob, shipment_details: e.target.value as ShipmentDetailsType})}>
                          {SHIPMENT_TYPES.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Type of Loading</label>
                        <select className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newJob.loading_type} onChange={e => setNewJob({...newJob, loading_type: e.target.value as LoadingType})}>
                          {LOADING_TYPES.map(l => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Volume (CBM)</label>
                        <input type="number" step="0.1" min="0" className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" value={newJob.volume_cbm} onChange={e => setNewJob({...newJob, volume_cbm: parseFloat(e.target.value)})} />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Shuttle Required?</label>
                      <div className="flex gap-3 bg-slate-50 p-2 rounded-xl border border-slate-200">
                          <button type="button" onClick={() => setNewJob({...newJob, shuttle: 'No'})} className={`flex-1 py-2 text-center rounded-lg text-xs font-bold transition-all ${newJob.shuttle === 'No' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>No</button>
                          <button type="button" onClick={() => setNewJob({...newJob, shuttle: 'Yes'})} className={`flex-1 py-2 text-center rounded-lg text-xs font-bold transition-all ${newJob.shuttle === 'Yes' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>Yes</button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Long Carry?</label>
                      <div className="flex gap-3 bg-slate-50 p-2 rounded-xl border border-slate-200">
                          <button type="button" onClick={() => setNewJob({...newJob, long_carry: 'No'})} className={`flex-1 py-2 text-center rounded-lg text-xs font-bold transition-all ${newJob.long_carry === 'No' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>No</button>
                          <button type="button" onClick={() => setNewJob({...newJob, long_carry: 'Yes'})} className={`flex-1 py-2 text-center rounded-lg text-xs font-bold transition-all ${newJob.long_carry === 'Yes' ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}`}>Yes</button>
                      </div>
                    </div>

                    <div className="md:col-span-2 space-y-2">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Transporter Module Integration</label>
                      <button 
                        type="button" 
                        onClick={() => setNewJob({...newJob, is_transporter: !newJob.is_transporter})}
                        className={`w-full flex items-center justify-between px-5 py-4 border-2 rounded-2xl transition-all duration-300 ${newJob.is_transporter ? 'bg-blue-50 border-blue-600 shadow-lg shadow-blue-100' : 'bg-slate-50 border-slate-200 hover:border-slate-300'}`}
                      >
                        <div className="flex items-center gap-4">
                          <div className={`p-2.5 rounded-xl transition-colors ${newJob.is_transporter ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                            <Truck className="w-5 h-5" />
                          </div>
                          <div className="text-left">
                            <p className={`text-sm font-black uppercase tracking-tight ${newJob.is_transporter ? 'text-blue-900' : 'text-slate-700'}`}>Enable Transporter Service</p>
                            <p className="text-[10px] text-slate-500 font-bold">This job will appear in the Transporter Module</p>
                          </div>
                        </div>
                        <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${newJob.is_transporter ? 'bg-blue-600 border-blue-600' : 'border-slate-300'}`}>
                          {newJob.is_transporter && <CheckCircle2 className="w-4 h-4 text-white" />}
                        </div>
                      </button>
                    </div>
                    
                    <div className="md:col-span-2 space-y-1.5">
                       <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-2"><FileText className="w-3 h-3"/> Description / Notes</label>
                       <textarea 
                         rows={2}
                         className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-1 focus:ring-blue-500 outline-none resize-none"
                         value={newJob.description}
                         onChange={e => setNewJob({...newJob, description: e.target.value})}
                         placeholder="Additional details..."
                       />
                    </div>
                 </div>
              </section>

              {/* Section 4: Special Requests */}
              <section>
                <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
                    <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600 border border-amber-100">
                        <AlertCircle className="w-4 h-4" /> 
                    </div>
                    <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wide">Special Requests</h4>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                      <h5 className="text-[10px] font-bold text-slate-900 uppercase tracking-widest">Resource Requests</h5>
                      <div className="grid grid-cols-1 gap-2">
                        {[
                          { label: 'Handyman Service', key: 'handyman' },
                          { label: 'Extra Manpower', key: 'manpower' },
                          { label: 'Overtime Policy', key: 'overtime' },
                        ].map(({ label: reqLabel, key }) => (
                          <label key={key} className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl cursor-pointer hover:bg-white border border-transparent hover:border-slate-200 transition-all">
                            <input type="checkbox" className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" checked={(newJob.special_requests as any)?.[key]} onChange={e => setNewJob({...newJob, special_requests: { ...newJob.special_requests!, [key]: e.target.checked }})} />
                            <span className="text-[11px] font-bold text-slate-700">{reqLabel}</span>
                          </label>
                        ))}
                      </div>
                  </div>
                  <div className="space-y-4">
                      <h5 className="text-[10px] font-bold text-slate-900 uppercase tracking-widest">Documents Required</h5>
                      <div className="grid grid-cols-1 gap-2">
                        {[
                          { label: 'Main Documentation', key: 'documents' },
                          { label: 'Inventory / Packing List', key: 'packingList' },
                          { label: 'Export Crate Certificate', key: 'crateCertificate' },
                          { label: 'Walk-through Review', key: 'walkThrough' },
                        ].map(({ label: reqLabel, key }) => (
                          <label key={key} className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl cursor-pointer hover:bg-white border border-transparent hover:border-slate-200 transition-all">
                            <input type="checkbox" className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" checked={(newJob.special_requests as any)?.[key]} onChange={e => setNewJob({...newJob, special_requests: { ...newJob.special_requests!, [key]: e.target.checked }})} />
                            <span className="text-[11px] font-bold text-slate-700">{reqLabel}</span>
                          </label>
                        ))}
                      </div>
                  </div>
                </div>
              </section>

              <div className="pt-6 flex gap-4 shrink-0">
                <button type="button" onClick={handleCloseModal} className="flex-1 py-4 font-bold text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-xl transition-all uppercase text-[10px] tracking-widest">Discard</button>
                <button type="submit" className="flex-1 py-4 font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-200 uppercase text-[10px] tracking-widest">
                    {isEditingMode ? 'Save Changes' : 'Authorize Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
