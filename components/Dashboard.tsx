
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { getUAEToday, getCleanJobNo } from '../utils';
import { Job, JobStatus, SystemSettings, JobCostSheet, CustomsStatus, BranchCode, BRANCHES, getBranchDetails, UserProfile, UserRole, Survey, SurveyStatus, AssignableSurveyor } from '../types';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Package, Clock, AlertCircle, TrendingUp, BarChart3, ArrowUpRight, Download, Loader2, Activity, Calendar, X, Filter, CalendarRange, ListFilter, Camera, DollarSign, FileText, PieChart as PieIcon, Globe, Users, Settings, Plus } from 'lucide-react';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import html2canvas from 'html2canvas';
import * as XLSX from 'xlsx';
import { supabase } from '../supabaseClient';
import { TerminalOperationsAnalysis } from './TerminalOperationsAnalysis';
import { getBranchSurveyors, subscribeToBranchSurveyors } from '../utils/surveyors';
import { SurveyorManagementModal } from './SurveyorManagementModal';

// Extend jsPDF with the autoTable plugin
type jsPDFWithAutoTable = jsPDF & {
  autoTable: (options: any) => jsPDF;
};

interface DashboardProps {
  jobs: Job[];
  settings: SystemSettings;
  onSetLimit: (date: string, limit: number) => void;
  isAdmin: boolean;
  activeBranch?: BranchCode;
  users?: UserProfile[];
  surveys?: Survey[];
  currentUser?: UserProfile;
}

export const Dashboard: React.FC<DashboardProps> = ({ 
  jobs, 
  settings, 
  isAdmin, 
  activeBranch = 'UAE', 
  users = [],
  surveys = [],
  currentUser
}) => {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [showDownloadOptions, setShowDownloadOptions] = useState(false);
  const [isScreenshotting, setIsScreenshotting] = useState(false);
  const [showManageSurveyorsModal, setShowManageSurveyorsModal] = useState(false);
  
  // Dynamic branch-specific assignable SDs / Surveyors
  const [assignableSurveyors, setAssignableSurveyors] = useState<AssignableSurveyor[]>(() =>
    getBranchSurveyors(activeBranch || 'UAE')
  );

  useEffect(() => {
    setAssignableSurveyors(getBranchSurveyors(activeBranch || 'UAE'));
  }, [activeBranch]);

  useEffect(() => {
    const unsubscribe = subscribeToBranchSurveyors((branch, updatedList) => {
      if (branch === (activeBranch || 'UAE')) {
        setAssignableSurveyors(updatedList);
      }
    });
    return unsubscribe;
  }, [activeBranch]);
  
  // Summary Modal State
  const [showSummary, setShowSummary] = useState(false);
  const [summaryFilterType, setSummaryFilterType] = useState<'day' | 'range' | 'month'>('day');
  const [summaryDate, setSummaryDate] = useState(getUAEToday());
  const [summaryStartDate, setSummaryStartDate] = useState(getUAEToday());
  const [summaryEndDate, setSummaryEndDate] = useState(getUAEToday());
  const [summaryMonth, setSummaryMonth] = useState(getUAEToday().slice(0, 7));

  // SD (Service Delivery) Team Date-to-Date Filter State (Defaults to current month)
  const [sdStartDate, setSdStartDate] = useState(() => {
    const todayStr = getUAEToday();
    return todayStr.slice(0, 7) + '-01'; // 1st of current month
  });
  const [sdEndDate, setSdEndDate] = useState(() => {
    const todayDate = new Date();
    // last day of current month
    const lastDay = new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0).toISOString().split('T')[0];
    return lastDay;
  });
  const [sdDatePreset, setSdDatePreset] = useState<'ALL' | 'TODAY' | 'THIS_MONTH' | 'LAST_MONTH'>('THIS_MONTH');

  const handleSetSdPreset = (preset: 'ALL' | 'TODAY' | 'THIS_MONTH' | 'LAST_MONTH') => {
    setSdDatePreset(preset);
    const todayStr = getUAEToday();
    const [year, month] = todayStr.split('-').map(Number);

    if (preset === 'ALL') {
      setSdStartDate('');
      setSdEndDate('');
    } else if (preset === 'TODAY') {
      setSdStartDate(todayStr);
      setSdEndDate(todayStr);
    } else if (preset === 'THIS_MONTH') {
      const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
      const lastDay = new Date(year, month, 0).toISOString().split('T')[0];
      setSdStartDate(firstDay);
      setSdEndDate(lastDay);
    } else if (preset === 'LAST_MONTH') {
      const lastMonthDate = new Date(year, month - 2, 1);
      const lmYear = lastMonthDate.getFullYear();
      const lmMonth = lastMonthDate.getMonth() + 1;
      const firstDay = `${lmYear}-${String(lmMonth).padStart(2, '0')}-01`;
      const lastDay = new Date(lmYear, lmMonth, 0).toISOString().split('T')[0];
      setSdStartDate(firstDay);
      setSdEndDate(lastDay);
    }
  };
  
  // Ref for the summary content to screenshot
  const summaryRef = useRef<HTMLDivElement>(null);

  const today = getUAEToday();
  const currentLimit = settings.daily_job_limits[today] || 10;
  // Filter out non-schedule activities from the capacity count as per user request
  const currentJobsCount = jobs.filter(j => 
    j.job_date === today && 
    j.status !== JobStatus.REJECTED && 
    !j.is_warehouse_activity &&
    !j.is_import_clearance &&
    !j.is_transporter
  ).length;



  const canManageSDTeam = currentUser?.role === UserRole.ADMIN || currentUser?.role === UserRole.SEMI_ADMIN || isAdmin;

  const stats = [
    { label: 'Job Executed', value: jobs.filter(j => j.status === JobStatus.ACTIVE && !j.is_transporter).length, icon: Package, color: 'text-blue-600', bg: 'bg-blue-50/50' },
    { label: 'Pending Pool', value: jobs.filter(j => j.status === JobStatus.PENDING_ADD && !j.is_transporter).length, icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50/50' },
    { label: 'Import Clearance', value: jobs.filter(j => j.is_import_clearance && j.customs_status !== CustomsStatus.CLEARED).length, icon: AlertCircle, color: 'text-rose-600', bg: 'bg-rose-50/50' },
    { label: 'Warehouse Activity', value: jobs.filter(j => j.is_warehouse_activity && j.job_date === today).length, icon: Package, color: 'text-indigo-600', bg: 'bg-indigo-50/50' },
  ];

  // Filtered Activities for Summary
  const filteredActivities = useMemo(() => {
    let filtered = jobs.filter(j => j.status !== JobStatus.REJECTED && !j.is_transporter);

    if (summaryFilterType === 'day') {
      filtered = filtered.filter(j => j.job_date === summaryDate);
    } else if (summaryFilterType === 'range') {
      filtered = filtered.filter(j => j.job_date >= summaryStartDate && j.job_date <= summaryEndDate);
    } else if (summaryFilterType === 'month') {
      filtered = filtered.filter(j => j.job_date.startsWith(summaryMonth));
    }

    const schedule = filtered.filter(j => !j.is_warehouse_activity && !j.is_import_clearance);
    const warehouse = filtered.filter(j => j.is_warehouse_activity);

    return { schedule, warehouse };
  }, [jobs, summaryFilterType, summaryDate, summaryStartDate, summaryEndDate, summaryMonth]);
  
  const handleGenerateExcel = () => {
    try {
      const scheduleJobs = jobs.filter(j => !j.is_warehouse_activity && !j.is_import_clearance && !j.is_transporter);
      const warehouseJobs = jobs.filter(j => j.is_warehouse_activity);
      const importJobs = jobs.filter(j => j.is_import_clearance);

      const wb = XLSX.utils.book_new();

      // Schedule Sheet
      const wsSchedule = XLSX.utils.json_to_sheet(scheduleJobs.map(j => ({
        'Job No.': j.id,
        'Shipper': j.shipper_name,
        'Date': j.job_date,
        'Time': j.job_time || 'N/A',
        'Location': j.location || 'N/A',
        'CBM': j.volume_cbm || 0,
        'Team Leader': j.team_leader || 'N/A',
        'Vehicles': j.vehicles?.join(', ') || 'N/A',
        'Status': j.status
      })));
      XLSX.utils.book_append_sheet(wb, wsSchedule, "Job Schedule");

      // Warehouse Sheet
      if (warehouseJobs.length > 0) {
        const wsWarehouse = XLSX.utils.json_to_sheet(warehouseJobs.map(j => ({
          'Job No.': j.id,
          'Shipper': j.shipper_name,
          'Date': j.job_date,
          'Requester ID': j.requester_id,
          'Status': j.status
        })));
        XLSX.utils.book_append_sheet(wb, wsWarehouse, "Warehouse Activity");
      }

      // Import Sheet
      if (importJobs.length > 0) {
        const wsImport = XLSX.utils.json_to_sheet(importJobs.map(j => ({
          'Job No.': j.id,
          'Shipper': j.shipper_name,
          'Agent': j.agent_name || 'N/A',
          'Date': j.job_date,
          'BOL No.': j.bol_number || 'N/A',
          'Container No.': j.container_number || 'N/A',
          'Customs Status': j.customs_status || 'N/A'
        })));
        XLSX.utils.book_append_sheet(wb, wsImport, "Import Clearance");
      }

      XLSX.writeFile(wb, `operations_report_${today}.xlsx`);
    } catch (error) {
      console.error("Failed to generate Excel:", error);
      alert("There was an error generating the Excel report.");
    }
  };

  const handleGeneratePdf = () => {
    setIsGeneratingPdf(true);
    try {
      const doc = new jsPDF() as jsPDFWithAutoTable;
      const generationDate = new Date().toLocaleDateString();

      const branchDetails = getBranchDetails(activeBranch);

      // Define header and footer for each page
      const pageContent = (data: any) => {
        // Header
        doc.setFontSize(18);
        doc.setTextColor(40);
        doc.setFont('helvetica', 'bold');
        doc.text(`WRITER Relocations - Operations Report (${branchDetails.name})`, data.settings.margin.left, 18);
        
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100);
        doc.text(`${branchDetails.legal_name} • ${branchDetails.address}`, data.settings.margin.left, 24);

        // Footer
        const pageCount = doc.getNumberOfPages ? doc.getNumberOfPages() : (doc.internal.pages.length - 1);
        doc.setFontSize(7.5);
        doc.setTextColor(140);
        doc.text(`Writer Relocations (${branchDetails.name} Hub) • ${branchDetails.address} • Page ${data.pageNumber} of ${pageCount}`, data.settings.margin.left, doc.internal.pageSize.height - 10);
        doc.text(`Generated on: ${generationDate}`, doc.internal.pageSize.width - data.settings.margin.right, doc.internal.pageSize.height - 10, { align: 'right' });
      };

      // Filter jobs into categories
      const scheduleJobs = jobs.filter(j => !j.is_warehouse_activity && !j.is_import_clearance && !j.is_transporter);
      const warehouseJobs = jobs.filter(j => j.is_warehouse_activity);
      const importJobs = jobs.filter(j => j.is_import_clearance);
      const transporterJobs = jobs.filter(j => j.is_transporter);

      // Color coding helper
      const getBaseId = (id: string) => {
        const match = id.match(/^[A-Z]+-\d{4}-\d{2}/);
        if (match) return match[0];
        return id.replace(/[-.](D?\d+)$/i, '');
      };

      const getRowColors = (jobsArray: Job[]) => {
        const counts: Record<string, number> = {};
        jobsArray.forEach(j => {
          const baseId = getBaseId(j.id);
          counts[baseId] = (counts[baseId] || 0) + 1;
        });

        const colors = [[255, 242, 204], [217, 234, 211], [201, 218, 248], [244, 204, 204], [217, 210, 233], [252, 229, 205]];
        let cIdx = 0;
        const colorMap: Record<string, number[]> = {};

        return jobsArray.map(j => {
          const baseId = getBaseId(j.id);
          if (counts[baseId] > 1) {
            if (!colorMap[baseId]) {
              colorMap[baseId] = colors[cIdx % colors.length];
              cIdx++;
            }
            return colorMap[baseId];
          }
          return null;
        });
      };

      const scheduleColors = getRowColors(scheduleJobs);
      const warehouseColors = getRowColors(warehouseJobs);
      const importColors = getRowColors(importJobs);

      // 1. Job Schedule Table
      doc.autoTable({
        startY: 30,
        head: [['Job No.', 'Shipper', 'Date', 'Time', 'Location', 'CBM', 'Team Leader', 'Vehicles', 'Status']],
        body: scheduleJobs.map(j => [j.id, j.shipper_name, j.job_date, j.job_time || 'N/A', j.location || 'N/A', j.volume_cbm || 0, j.team_leader || 'N/A', j.vehicles?.join(', ') || 'N/A', j.status]),
        didDrawPage: pageContent,
        headStyles: { fillColor: [22, 163, 74] },
        margin: { top: 30 },
        tableWidth: 'auto',
        styles: { fontSize: 8, cellPadding: 2 },
        columnStyles: { 4: { cellWidth: 40 } },
        didParseCell: function(data: any) {
          if (data.section === 'head' && data.column.index === 0) {
            data.cell.text = ['Job Schedule'];
          }
          if (data.section === 'body' && scheduleColors[data.row.index]) {
            data.cell.styles.fillColor = scheduleColors[data.row.index];
          }
        },
      });

      // 2. Warehouse Activity Table
      if (warehouseJobs.length > 0) {
        doc.autoTable({
          head: [['Job No.', 'Shipper', 'Date', 'Requester ID', 'Status']],
          body: warehouseJobs.map(j => [j.id, j.shipper_name, j.job_date, j.requester_id, j.status]),
          didDrawPage: pageContent,
          headStyles: { fillColor: [37, 99, 235] },
          margin: { top: 30 },
          styles: { fontSize: 8, cellPadding: 2 },
          didParseCell: function(data: any) {
            if (data.section === 'head' && data.column.index === 0) {
              data.cell.text = ['Warehouse Activity'];
            }
            if (data.section === 'body' && warehouseColors[data.row.index]) {
              data.cell.styles.fillColor = warehouseColors[data.row.index];
            }
          },
        });
      }

      // 3. Import Clearance Table
      if (importJobs.length > 0) {
        doc.autoTable({
          head: [['Job No.', 'Shipper', 'Agent', 'Date', 'BOL No.', 'Container No.', 'Customs Status']],
          body: importJobs.map(j => [j.id, j.shipper_name, j.agent_name || 'N/A', j.job_date, j.bol_number || 'N/A', j.container_number || 'N/A', j.customs_status || 'N/A']),
          didDrawPage: pageContent,
          headStyles: { fillColor: [79, 70, 229] },
          margin: { top: 30 },
          styles: { fontSize: 8, cellPadding: 2 },
          didParseCell: function(data: any) {
            if (data.section === 'head' && data.column.index === 0) {
              data.cell.text = ['Import Clearance'];
            }
            if (data.section === 'body' && importColors[data.row.index]) {
              data.cell.styles.fillColor = importColors[data.row.index];
            }
          },
        });
      }

      doc.save(`operations_report_${activeBranch}_${today}.pdf`);
    } catch (error) {
      console.error("Failed to generate PDF:", error);
      alert("There was an error generating the PDF report.");
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadSummaryPdf = () => {
    const doc = new jsPDF() as jsPDFWithAutoTable;
    const generationDate = new Date().toLocaleDateString();

    const branchDetails = getBranchDetails(activeBranch);

    // Define header and footer
    const pageContent = (data: any) => {
        doc.setFontSize(18);
        doc.setTextColor(40);
        doc.setFont('helvetica', 'bold');
        doc.text(`Activities Summary Report (${branchDetails.name})`, data.settings.margin.left, 18);
        
        doc.setFontSize(8);
        doc.setTextColor(100);
        doc.text(`${branchDetails.legal_name} • ${branchDetails.address}`, data.settings.margin.left, 24);
        doc.text(`Filter: ${summaryFilterType.toUpperCase()} - ${summaryFilterType === 'day' ? summaryDate : summaryFilterType === 'range' ? `${summaryStartDate} to ${summaryEndDate}` : summaryMonth}`, data.settings.margin.left, 29);

        const pageCount = doc.getNumberOfPages ? doc.getNumberOfPages() : (doc.internal.pages.length - 1);
        doc.setFontSize(7.5);
        doc.setTextColor(140);
        doc.text(`Writer Relocations (${branchDetails.name} Hub) • ${branchDetails.address} • Page ${data.pageNumber} of ${pageCount}`, data.settings.margin.left, doc.internal.pageSize.height - 10);
        doc.text(`Generated on: ${generationDate}`, doc.internal.pageSize.width - data.settings.margin.right, doc.internal.pageSize.height - 10, { align: 'right' });
    };

    // Color coding helper
    const getBaseId = (id: string) => {
      const match = id.match(/^[A-Z]+-\d{4}-\d{2}/);
      if (match) return match[0];
      return id.replace(/[-.](D?\d+)$/i, '');
    };

    const getRowColors = (jobsArray: Job[]) => {
      const counts: Record<string, number> = {};
      jobsArray.forEach(j => {
        const baseId = getBaseId(j.id);
        counts[baseId] = (counts[baseId] || 0) + 1;
      });

      const colors = [[255, 242, 204], [217, 234, 211], [201, 218, 248], [244, 204, 204], [217, 210, 233], [252, 229, 205]];
      let cIdx = 0;
      const colorMap: Record<string, number[]> = {};

      return jobsArray.map(j => {
        const baseId = getBaseId(j.id);
        if (counts[baseId] > 1) {
          if (!colorMap[baseId]) {
            colorMap[baseId] = colors[cIdx % colors.length];
            cIdx++;
          }
          return colorMap[baseId];
        }
        return null;
      });
    };

    const scheduleColors = getRowColors(filteredActivities.schedule);
    const warehouseColors = getRowColors(filteredActivities.warehouse);

    let finalY = 35;

    // 1. Job Schedule Table
    if (filteredActivities.schedule.length > 0) {
        doc.autoTable({
            startY: finalY,
            head: [['Job No.', 'Shipper', 'Date', 'Time', 'Location', 'CBM', 'Team Leader', 'Vehicles', 'Status']],
            body: filteredActivities.schedule.map(j => [j.id, j.shipper_name, j.job_date, j.job_time || 'N/A', j.location || 'N/A', j.volume_cbm || 0, j.team_leader || 'N/A', j.vehicles?.join(', ') || 'N/A', j.status]),
            didDrawPage: pageContent,
            headStyles: { fillColor: [22, 163, 74] }, // Emerald
            margin: { top: 35 },
            styles: { fontSize: 8 },
            didParseCell: function(data: any) {
                if (data.section === 'head' && data.column.index === 0) {
                    data.cell.text = ['Job Schedule'];
                }
                if (data.section === 'body' && scheduleColors[data.row.index]) {
                    data.cell.styles.fillColor = scheduleColors[data.row.index];
                }
            },
        });
        finalY = (doc as any).lastAutoTable.finalY + 10;
    }

    // 2. Warehouse Activity Table
    if (filteredActivities.warehouse.length > 0) {
        doc.autoTable({
            startY: finalY,
            head: [['Job No.', 'Shipper', 'Date', 'Activity', 'Requester', 'Status']],
            body: filteredActivities.warehouse.map(j => [j.id, j.shipper_name, j.job_date, j.activity_name || '-', j.requester_id, j.status]),
            didDrawPage: pageContent,
            headStyles: { fillColor: [37, 99, 235] }, // Blue
            margin: { top: 35 },
            styles: { fontSize: 8 },
            didParseCell: function(data: any) {
                if (data.section === 'head' && data.column.index === 0) {
                    data.cell.text = ['Warehouse Activity'];
                }
                if (data.section === 'body' && warehouseColors[data.row.index]) {
                    data.cell.styles.fillColor = warehouseColors[data.row.index];
                }
            },
        });
    }
    
    if (filteredActivities.schedule.length === 0 && filteredActivities.warehouse.length === 0) {
         doc.text("No records found for the selected period.", 14, 40);
    }

    doc.save(`activities_summary_${activeBranch}_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const handleScreenshot = async () => {
    if (!summaryRef.current) return;
    setIsScreenshotting(true);
    try {
        const canvas = await html2canvas(summaryRef.current, {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',
            ignoreElements: (element) => element.id === 'summary-close-btn'
        });
        
        const link = document.createElement('a');
        link.download = `activities_summary_${activeBranch}_${new Date().toISOString().split('T')[0]}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
    } catch (e) {
        console.error("Screenshot failed:", e);
        alert("Failed to capture screenshot.");
    } finally {
        setIsScreenshotting(false);
    }
  };


  return (
    <div className="space-y-10 animate-in fade-in duration-700">
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-8">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-3xl md:text-4xl font-black text-slate-800 tracking-tight">Terminal Hub</h2>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-blue-100 text-blue-900 border border-blue-200">
              <span className="text-base">{BRANCHES[activeBranch]?.flag}</span>
              Branch: {BRANCHES[activeBranch]?.name} ({activeBranch})
            </span>
          </div>
          <p className="text-slate-500 font-medium text-lg mt-2 flex flex-wrap items-center gap-2">
            Operations throughput & performance analytics for {BRANCHES[activeBranch]?.name}
            <span className="inline-flex items-center gap-1 text-emerald-600 text-xs font-bold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-100">
              <ArrowUpRight className="w-3 h-3" />
              Currency: {BRANCHES[activeBranch]?.currency}
            </span>
          </p>
        </div>
        
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
          <button 
            onClick={() => setShowManageSurveyorsModal(true)}
            className="flex items-center justify-center gap-2 bg-indigo-600 text-white px-5 py-3 rounded-xl hover:bg-indigo-700 transition-all font-bold uppercase text-[10px] tracking-widest shadow-md shadow-indigo-200 cursor-pointer"
            title={`Configure assignable SDs / Surveyors for ${BRANCHES[activeBranch]?.name || activeBranch} (Add, Edit, Delete)`}
          >
            <Users className="w-4 h-4" /> Manage SD Team ({BRANCHES[activeBranch]?.name})
          </button>

          <button 
            onClick={() => setShowSummary(true)}
            className="flex items-center justify-center gap-2 bg-blue-600 text-white px-6 py-3 rounded-xl hover:bg-blue-700 transition-all font-bold uppercase text-[10px] tracking-widest shadow-md shadow-blue-200 cursor-pointer"
          >
            <Activity className="w-4 h-4" /> Activities Summary
          </button>

          <div className="relative">
            <button
              onClick={() => setShowDownloadOptions(!showDownloadOptions)}
              disabled={isGeneratingPdf}
              className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-900 text-white px-6 py-3 rounded-xl hover:bg-slate-800 transition-all font-bold uppercase text-[10px] tracking-widest shadow-md disabled:opacity-60"
            >
              {isGeneratingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {isGeneratingPdf ? 'Generating...' : 'Download Full Report'}
            </button>
            
            {showDownloadOptions && (
              <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-xl border border-slate-100 py-2 z-50 animate-in fade-in slide-in-from-top-2">
                <button 
                  onClick={() => { handleGeneratePdf(); setShowDownloadOptions(false); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-blue-600 transition-colors"
                >
                  <FileText className="w-4 h-4" /> PDF Document
                </button>
                <button 
                  onClick={() => { handleGenerateExcel(); setShowDownloadOptions(false); }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-emerald-600 transition-colors"
                >
                  <BarChart3 className="w-4 h-4" /> Excel Spreadsheet
                </button>
              </div>
            )}
          </div>
          
          <div className="flex items-center gap-6 bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 w-full sm:w-auto">
             <div className="text-right flex-1 sm:flex-none">
               <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-2">Facility Load Factor</p>
               <div className="flex items-center gap-3 justify-end">
                  <span className="text-3xl font-black text-slate-900">{currentJobsCount} <span className="text-slate-300 font-medium">/</span> {currentLimit}</span>
                  <div className="w-12 h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-blue-500 transition-all duration-1000" 
                      style={{ width: `${Math.min(100, (currentJobsCount / currentLimit) * 100)}%` }}
                    ></div>
                  </div>
               </div>
             </div>
             <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center border border-slate-100 shrink-0">
                <BarChart3 className="w-7 h-7 text-slate-300" />
             </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-8">
        {stats.map((stat, i) => (
          <div key={i} className="bg-white p-3.5 sm:p-5 md:p-8 rounded-[1.5rem] md:rounded-[2rem] border border-slate-200 shadow-sm hover:shadow-xl transition-all group cursor-default">
            <div className="flex flex-col md:flex-row items-center md:items-center gap-2.5 sm:gap-4 md:gap-8 text-center md:text-left">
              <div className={`${stat.bg} p-2.5 sm:p-3 md:p-5 rounded-xl md:rounded-2xl transition-all group-hover:scale-110 border border-transparent group-hover:border-slate-100 shadow-sm shrink-0`}>
                <stat.icon className={`w-5 h-5 md:w-8 md:h-8 ${stat.color}`} />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[9px] sm:text-[10px] md:text-[11px] font-black text-slate-400 uppercase tracking-wider mb-0.5 md:mb-1.5 break-words leading-tight">{stat.label}</p>
                <p className="text-lg sm:text-2xl md:text-3xl font-black text-slate-900 tracking-tight break-words leading-none">{stat.value}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* SD (Service Delivery) Team Hub - Dynamic across UAE, QATAR, and KSA */}
      <div className="bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 border border-indigo-100 rounded-[2rem] p-5 sm:p-6 md:p-8 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-2xl leading-none">{BRANCHES[activeBranch]?.flag}</span>
            <h3 className="text-base sm:text-lg md:text-xl font-black text-slate-800 tracking-tight">
              SD (Service Delivery) Team • {BRANCHES[activeBranch]?.name} Hub
            </h3>
            <span className="text-[10px] uppercase font-black px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
              {assignableSurveyors.length} Active SDs
            </span>
          </div>

          {canManageSDTeam && (
            <button
              type="button"
              onClick={() => setShowManageSurveyorsModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider transition-all shadow-md shadow-indigo-200 cursor-pointer self-start sm:self-auto"
              title={`Configure assignable SDs / Surveyors for ${BRANCHES[activeBranch]?.name || activeBranch} (Add, Edit, Delete)`}
            >
              <Settings className="w-4 h-4" />
              <span>Manage SD Team</span>
            </button>
          )}
        </div>

        {/* Date to Date Picker Bar for SD Executed Jobs */}
        <div className="bg-white/80 backdrop-blur-xs p-3.5 sm:p-4 rounded-2xl border border-indigo-100 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
              <CalendarRange className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                <span>Filter Executed Jobs by Date Range</span>
                <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
                  1 Job No = 1 Count
                </span>
              </p>
              <p className="text-[10px] font-medium text-slate-400">
                Check how many unique jobs were executed by each SD between the chosen dates
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Quick Presets */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
              {(['THIS_MONTH', 'LAST_MONTH', 'TODAY', 'ALL'] as const).map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSetSdPreset(preset)}
                  className={`px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all ${
                    sdDatePreset === preset 
                      ? 'bg-white text-indigo-700 shadow-xs' 
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {preset === 'THIS_MONTH' ? 'This Month' : preset === 'LAST_MONTH' ? 'Last Month' : preset === 'TODAY' ? 'Today' : 'All Time'}
                </button>
              ))}
            </div>

            {/* Date to Date Inputs */}
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] uppercase font-black text-slate-400">From</span>
                <input
                  type="date"
                  value={sdStartDate}
                  onChange={(e) => {
                    setSdStartDate(e.target.value);
                    setSdDatePreset('ALL');
                  }}
                  className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer"
                  title="Start Date"
                />
              </div>
              <span className="text-slate-300 font-black">→</span>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] uppercase font-black text-slate-400">To</span>
                <input
                  type="date"
                  value={sdEndDate}
                  onChange={(e) => {
                    setSdEndDate(e.target.value);
                    setSdDatePreset('ALL');
                  }}
                  className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer"
                  title="End Date"
                />
              </div>
              {(sdStartDate || sdEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setSdStartDate('');
                    setSdEndDate('');
                    setSdDatePreset('ALL');
                  }}
                  className="p-1 hover:bg-slate-200 rounded-md text-slate-400 hover:text-slate-700 transition-colors ml-1"
                  title="Clear date filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5 sm:gap-4">
          {assignableSurveyors.map((sd) => {
            // Find matched user profile if any
            const matchedUser = users.find(u =>
              u.employee_id?.toLowerCase() === sd.id.toLowerCase() ||
              u.id?.toLowerCase() === sd.id.toLowerCase() ||
              u.username?.toLowerCase() === sd.id.toLowerCase() ||
              u.name?.toLowerCase() === sd.name.toLowerCase()
            );

            // 1. Calculate UNIQUE Job Executed (submitted/requested by SD or linked via booked survey)
            // Rule: 1 Job Number without prefix/suffix/multi-day tag counts as 1 only
            const uniqueExecutedJobsSet = new Set<string>();

            // Check jobs executed (status ACTIVE, not transporter) within date range
            (jobs || []).forEach(j => {
              if (j.status !== JobStatus.ACTIVE || j.is_transporter) return;
              if (j.branch && j.branch !== activeBranch) return;

              // Date to Date Filtering
              if (sdStartDate && j.job_date < sdStartDate) return;
              if (sdEndDate && j.job_date > sdEndDate) return;

              const reqId = (j.requester_id || '').toLowerCase();
              const isDirectRequester = 
                reqId === sd.id.toLowerCase() ||
                reqId === sd.name.toLowerCase() ||
                (matchedUser && (
                  reqId === (matchedUser.employee_id || '').toLowerCase() ||
                  reqId === (matchedUser.id || '').toLowerCase() ||
                  reqId === (matchedUser.username || '').toLowerCase() ||
                  reqId === (matchedUser.name || '').toLowerCase()
                ));

              if (isDirectRequester) {
                const cleanNo = getCleanJobNo(j.id) || j.title || j.id;
                uniqueExecutedJobsSet.add(cleanNo);
              }
            });

            // Also correlate with surveys booked by this SD that carry an executed job_number
            const sdSurveys = (surveys || []).filter(s => {
              const matchesSurveyor = s.surveyor_name.toLowerCase() === sd.name.toLowerCase();
              const matchesBranch = s.branch ? s.branch === activeBranch : true;
              if (!matchesSurveyor || !matchesBranch) return false;
              if (sdStartDate && s.survey_date < sdStartDate) return false;
              if (sdEndDate && s.survey_date > sdEndDate) return false;
              return true;
            });

            sdSurveys.forEach(s => {
              if (s.job_number && s.status === SurveyStatus.BOOKED) {
                const cleanSurveyJobNo = getCleanJobNo(s.job_number);
                // Verify if this job exists as executed in jobs within date range
                const isExecuted = (jobs || []).some(j => 
                  j.status === JobStatus.ACTIVE && 
                  !j.is_transporter &&
                  (sdStartDate ? j.job_date >= sdStartDate : true) &&
                  (sdEndDate ? j.job_date <= sdEndDate : true) &&
                  (getCleanJobNo(j.id) === cleanSurveyJobNo || j.id === s.job_number)
                );
                if (isExecuted) {
                  uniqueExecutedJobsSet.add(cleanSurveyJobNo);
                }
              }
            });

            const uniqueJobExecutedCount = uniqueExecutedJobsSet.size;
            const booked = sdSurveys.filter(s => s.status === SurveyStatus.BOOKED).length;
            const pending = sdSurveys.filter(s => s.status === SurveyStatus.PENDING).length;

            return (
              <div 
                key={sd.id} 
                className="bg-white p-4 rounded-2xl border border-indigo-100 hover:border-indigo-300 hover:shadow-md transition-all group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="w-8 h-8 rounded-full bg-indigo-50 group-hover:bg-indigo-600 text-indigo-600 group-hover:text-white font-black text-xs flex items-center justify-center transition-colors shadow-xs">
                      {sd.name.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                      {sd.id}
                    </span>
                  </div>
                  <h4 className="font-black text-xs sm:text-sm text-slate-800 break-words leading-snug mb-0.5" title={sd.name}>
                    {sd.name}
                  </h4>
                  <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider mb-2">
                    SD Coordinator
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-slate-500">Job Executed:</span>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 font-black">
                      {uniqueJobExecutedCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                    <span>Surveys:</span>
                    <span>
                      <strong className="text-emerald-600 font-extrabold">{booked}</strong> booked
                      {pending > 0 && <span className="text-amber-500 ml-1">• {pending} pend</span>}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {canManageSDTeam && (
            <button
              type="button"
              onClick={() => setShowManageSurveyorsModal(true)}
              className="p-4 rounded-2xl border-2 border-dashed border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50/50 transition-all flex flex-col items-center justify-center text-center gap-2 group cursor-pointer min-h-[110px]"
              title={`Add a new SD coordinator to ${BRANCHES[activeBranch]?.name || activeBranch}`}
            >
              <div className="w-7 h-7 rounded-full bg-indigo-100 group-hover:bg-indigo-600 text-indigo-600 group-hover:text-white flex items-center justify-center transition-colors">
                <Plus className="w-4 h-4" />
              </div>
              <span className="text-xs font-black text-indigo-700 uppercase tracking-wider">
                + Add / Edit SDs
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Precision Operations & Unique Job Analysis Engine (Replaces Job Trend Analysis) */}
      <TerminalOperationsAnalysis 
        jobs={jobs} 
        users={users} 
        activeBranch={activeBranch} 
      />

      {/* Activities Summary Modal */}
      {showSummary && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
          <div ref={summaryRef} className="bg-white rounded-[2rem] w-full max-w-5xl shadow-2xl flex flex-col h-[90vh] overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 md:p-8 border-b bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4 md:gap-6 shrink-0 relative overflow-hidden">
              <div className="flex items-center gap-3 md:gap-4 z-10">
                <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-200 shrink-0">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg md:text-xl font-black text-slate-800 tracking-tight uppercase">Activities Summary</h3>
                  <p className="text-[9px] md:text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5 md:mt-1">Operational View</p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-end md:self-auto z-10">
                <button 
                    onClick={handleDownloadSummaryPdf}
                    className="flex items-center gap-2 bg-white border border-slate-200 text-slate-600 px-3 md:px-4 py-2 md:py-2.5 rounded-xl text-[9px] md:text-[10px] font-bold uppercase tracking-widest hover:bg-slate-50 transition-all shadow-sm"
                >
                    <Download className="w-3.5 h-3.5 md:w-4 md:h-4 text-blue-600" /> <span className="hidden md:inline">PDF</span>
                </button>
                <button 
                    onClick={handleScreenshot}
                    disabled={isScreenshotting}
                    className="flex items-center gap-2 bg-white border border-slate-200 text-slate-600 px-3 md:px-4 py-2 md:py-2.5 rounded-xl text-[9px] md:text-[10px] font-bold uppercase tracking-widest hover:bg-slate-50 transition-all disabled:opacity-50 shadow-sm"
                >
                    {isScreenshotting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 text-blue-600" />}
                    <span className="hidden md:inline">Screenshot</span>
                </button>
                <button id="summary-close-btn" onClick={() => setShowSummary(false)} className="p-2 hover:bg-slate-200 bg-slate-100 rounded-xl transition-all text-slate-400 ml-1">
                  <X className="w-4 h-4 md:w-6 md:h-6" />
                </button>
              </div>
            </div>

            {/* Controls */}
            <div className="p-4 md:p-6 border-b border-slate-100 flex flex-col items-stretch lg:flex-row gap-4 md:gap-6 lg:items-center bg-white shrink-0">
               <div className="flex bg-slate-100 p-1 rounded-xl w-full lg:w-auto">
                  <button onClick={() => setSummaryFilterType('day')} className={`flex-1 lg:flex-none flex items-center justify-center gap-2 px-3 md:px-4 py-2 rounded-lg text-[9px] md:text-[10px] font-bold uppercase tracking-widest transition-all ${summaryFilterType === 'day' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <Calendar className="w-3.5 h-3.5" /> Day
                  </button>
                  <button onClick={() => setSummaryFilterType('range')} className={`flex-1 lg:flex-none flex items-center justify-center gap-2 px-3 md:px-4 py-2 rounded-lg text-[9px] md:text-[10px] font-bold uppercase tracking-widest transition-all ${summaryFilterType === 'range' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <CalendarRange className="w-3.5 h-3.5" /> Range
                  </button>
                  <button onClick={() => setSummaryFilterType('month')} className={`flex-1 lg:flex-none flex items-center justify-center gap-2 px-3 md:px-4 py-2 rounded-lg text-[9px] md:text-[10px] font-bold uppercase tracking-widest transition-all ${summaryFilterType === 'month' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                    <ListFilter className="w-3.5 h-3.5" /> Month
                  </button>
               </div>

               <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  {summaryFilterType === 'day' && (
                    <input type="date" value={summaryDate} onChange={(e) => setSummaryDate(e.target.value)} className="w-full sm:w-auto px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500" />
                  )}
                  {summaryFilterType === 'range' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
                      <input type="date" value={summaryStartDate} onChange={(e) => setSummaryStartDate(e.target.value)} className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500" />
                      <span className="hidden sm:inline text-slate-400 font-bold">-</span>
                      <input type="date" value={summaryEndDate} onChange={(e) => setSummaryEndDate(e.target.value)} className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                  )}
                  {summaryFilterType === 'month' && (
                    <input type="month" value={summaryMonth} onChange={(e) => setSummaryMonth(e.target.value)} className="w-full sm:w-auto px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500" />
                  )}
               </div>
            </div>

            {/* Content List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar p-6 md:p-8 bg-slate-50/50">
               <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  
                  {/* Job Schedule List */}
                  <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200 h-full">
                     <div className="flex items-center justify-between mb-6">
                        <h4 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                           <span className="w-2 h-6 bg-emerald-500 rounded-full"></span>
                           Job Schedule
                        </h4>
                        <span className="bg-emerald-50 text-emerald-600 px-3 py-1 rounded-full text-[10px] font-bold uppercase">{filteredActivities.schedule.length} Jobs</span>
                     </div>
                     <div className="space-y-4">
                        {filteredActivities.schedule.length === 0 ? (
                           <div className="text-center py-10 text-slate-400 font-medium text-sm italic">No scheduled jobs found for selection.</div>
                        ) : (
                           filteredActivities.schedule.map(job => (
                              <div key={job.id} className="p-4 rounded-2xl border border-slate-100 hover:border-emerald-200 hover:bg-emerald-50/30 transition-all bg-white group">
                                 <div className="flex justify-between items-start mb-2">
                                    <span className="text-[10px] font-bold text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">{job.job_date} • {job.job_time}</span>
                                    <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded ${job.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{job.status}</span>
                                 </div>
                                 <h5 className="font-bold text-slate-800 text-sm mb-1">{job.shipper_name}</h5>
                                 <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                                    <span className="truncate max-w-[150px]">{job.location}</span>
                                    <span className="text-slate-300">|</span>
                                    <span>{job.volume_cbm} CBM</span>
                                 </div>
                                 <div className="pt-2 border-t border-slate-50 flex gap-2 text-[10px] font-bold text-slate-400">
                                    <span className="uppercase">TL: {job.team_leader || 'N/A'}</span>
                                    {job.vehicles && job.vehicles.length > 0 && <span className="uppercase">• {job.vehicles[0]}</span>}
                                 </div>
                              </div>
                           ))
                        )}
                     </div>
                  </div>

                  {/* Warehouse Activities List */}
                  <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-200 h-full">
                     <div className="flex items-center justify-between mb-6">
                        <h4 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                           <span className="w-2 h-6 bg-blue-500 rounded-full"></span>
                           Warehouse Area
                        </h4>
                        <span className="bg-blue-50 text-blue-600 px-3 py-1 rounded-full text-[10px] font-bold uppercase">{filteredActivities.warehouse.length} Slots</span>
                     </div>
                     <div className="space-y-4">
                        {filteredActivities.warehouse.length === 0 ? (
                           <div className="text-center py-10 text-slate-400 font-medium text-sm italic">No warehouse activity found for selection.</div>
                        ) : (
                           filteredActivities.warehouse.map(job => (
                              <div key={job.id} className="p-4 rounded-2xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50/30 transition-all bg-white group">
                                 <div className="flex justify-between items-start mb-2">
                                    <span className="text-[10px] font-bold text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">{job.job_date}</span>
                                    <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-blue-100 text-blue-700">WAREHOUSE</span>
                                 </div>
                                 <h5 className="font-bold text-slate-800 text-sm mb-1">{job.shipper_name}</h5>
                                 <p className="text-xs text-slate-500 font-medium mb-2">{job.activity_name || 'General Activity'}</p>
                                 <div className="pt-2 border-t border-slate-50 text-[10px] font-bold text-slate-400">
                                    <span className="uppercase">Req By: {job.requester_id}</span>
                                 </div>
                              </div>
                           ))
                        )}
                     </div>
                  </div>

               </div>
            </div>
          </div>
        </div>
      )}

      {/* Surveyor / SD Management Modal */}
      {canManageSDTeam && (
        <SurveyorManagementModal 
          isOpen={showManageSurveyorsModal}
          onClose={() => setShowManageSurveyorsModal(false)}
          activeBranch={activeBranch}
          surveys={surveys}
          onSurveyorsUpdated={(branch, updated) => {
            if (branch === activeBranch) {
              setAssignableSurveyors(updated);
            }
          }}
        />
      )}
    </div>
  );
};