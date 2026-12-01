"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { LampiranTindakanItem, PengajuanItem } from "@/app/actions/data-ampera";

interface BuktiTindakanModalProps {
  pengajuan: PengajuanItem | null;
  isOpen: boolean;
  onClose: () => void;
  initialAttachmentId?: number | null;
}

export function formatLampiranSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "Berkas Tersimpan";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isPdfLampiran(item: LampiranTindakanItem): boolean {
  return (
    item.tipeFile === "application/pdf" ||
    item.namaFile.toLowerCase().endsWith(".pdf") ||
    item.url.toLowerCase().split("?")[0].endsWith(".pdf")
  );
}

/**
 * Mengunduh berkas lampiran langsung ke perangkat dengan nama file asli
 * (mendukung URL lokal maupun cross-origin Supabase Storage via Blob).
 */
export async function downloadLampiranFile(url: string, filename: string): Promise<void> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename || "Bukti-Tindakan-BBPOM";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
  } catch {
    // Fallback jika diblokir CORS eksternal
    const link = document.createElement("a");
    link.href = url;
    link.download = filename || "Bukti-Tindakan-BBPOM";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

export function BuktiTindakanModal({
  pengajuan,
  isOpen,
  onClose,
  initialAttachmentId = null,
}: BuktiTindakanModalProps) {
  const [mounted, setMounted] = useState(false);
  const lampiranList = pengajuan?.lampiranTindakan || [];

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [downloadingId, setDownloadingId] = useState<number | "ALL" | null>(null);
  const [scale, setScale] = useState(1);

  // State khusus pratinjau PDF via PDF.js
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfRenderTaskRef = useRef<RenderTask | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState(1);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfFallbackIframe, setPdfFallbackIframe] = useState(false);
  const [resizeTick, setResizeTick] = useState(0);

  // Drag-to-pan saat di-zoom
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // Pilih berkas awal saat modal dibuka
  useEffect(() => {
    if (!isOpen || lampiranList.length === 0) return;
    if (initialAttachmentId !== null) {
      const idx = lampiranList.findIndex((item) => item.id === initialAttachmentId);
      setSelectedIndex(idx >= 0 ? idx : 0);
    } else {
      setSelectedIndex(0);
    }
    setScale(1);
  }, [isOpen, pengajuan?.id, initialAttachmentId, lampiranList.length]);

  // Kunci scroll body & tutup dengan ESC
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  // Pantau resize untuk merender ulang ukuran canvas PDF
  useEffect(() => {
    if (!isOpen) return;
    const onResize = () => setResizeTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [isOpen]);

  const activeItem = lampiranList[selectedIndex] || lampiranList[0] || null;
  const activeIsPdf = activeItem ? isPdfLampiran(activeItem) : false;

  // Muat dokumen PDF saat activeItem berupa PDF
  useEffect(() => {
    if (!isOpen || !activeItem || !activeIsPdf) {
      setPdfDoc(null);
      setPdfPage(1);
      setPdfTotalPages(1);
      setPdfFallbackIframe(false);
      return;
    }

    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;

    async function loadPdf(url: string) {
      setPdfLoading(true);
      setPdfFallbackIframe(false);
      setPdfDoc(null);
      setPdfPage(1);

      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const doc = await pdfjs.getDocument({ url }).promise;
        loadedDoc = doc;
        if (cancelled) {
          doc.destroy?.();
          return;
        }
        setPdfDoc(doc);
        setPdfTotalPages(doc.numPages || 1);
        setPdfLoading(false);
      } catch (err) {
        console.warn("[BuktiTindakanModal] Fallback ke iframe untuk PDF:", err);
        if (!cancelled) {
          setPdfFallbackIframe(true);
          setPdfLoading(false);
        }
      }
    }

    loadPdf(activeItem.url);

    return () => {
      cancelled = true;
      if (pdfRenderTaskRef.current) {
        try {
          pdfRenderTaskRef.current.cancel();
        } catch {}
      }
      loadedDoc?.destroy?.();
    };
  }, [isOpen, activeItem?.id, activeItem?.url, activeIsPdf]);

  // Render halaman PDF aktif ke Canvas
  useEffect(() => {
    if (!isOpen || !pdfDoc || !activeIsPdf || pdfFallbackIframe) return;

    let cancelled = false;

    async function renderPdfPage() {
      try {
        if (pdfRenderTaskRef.current) {
          try {
            pdfRenderTaskRef.current.cancel();
          } catch {}
        }

        const targetPage = Math.min(Math.max(1, pdfPage), pdfTotalPages);
        const page = await pdfDoc!.getPage(targetPage);
        if (cancelled) return;

        const canvas = pdfCanvasRef.current;
        const container = previewContainerRef.current;
        if (!canvas || !container) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const horizontalPadding = container.clientWidth < 640 ? 20 : 48;
        const availableWidth = Math.max(220, Math.min(900, container.clientWidth - horizontalPadding));
        const fitScale = (availableWidth / baseViewport.width) * scale;

        const viewport = page.getViewport({ scale: fitScale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2.5);

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const task = page.render({
          canvas,
          viewport,
          transform:
            outputScale !== 1
              ? [outputScale, 0, 0, outputScale, 0, 0]
              : undefined,
        });
        pdfRenderTaskRef.current = task;
        await task.promise;
      } catch (err: unknown) {
        if ((err as { name?: string } | null)?.name !== "RenderingCancelledException") {
          console.warn("[BuktiTindakanModal] Gagal merender halaman PDF:", err);
        }
      }
    }

    renderPdfPage();

    return () => {
      cancelled = true;
      if (pdfRenderTaskRef.current) {
        try {
          pdfRenderTaskRef.current.cancel();
        } catch {}
      }
    };
  }, [isOpen, pdfDoc, pdfPage, pdfTotalPages, scale, activeIsPdf, pdfFallbackIframe, resizeTick]);

  const handleSelectFile = (idx: number) => {
    setSelectedIndex(idx);
    setScale(1);
    setPdfPage(1);
  };

  const handleDownloadSingle = async (item: LampiranTindakanItem) => {
    setDownloadingId(item.id);
    try {
      await downloadLampiranFile(item.url, item.namaFile);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadAll = async () => {
    if (lampiranList.length === 0) return;
    setDownloadingId("ALL");
    try {
      for (const item of lampiranList) {
        await downloadLampiranFile(item.url, item.namaFile);
        await new Promise((r) => setTimeout(r, 250));
      }
    } finally {
      setDownloadingId(null);
    }
  };

  // Drag-to-pan handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1 || !previewContainerRef.current) return;
    setIsDragging(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: previewContainerRef.current.scrollLeft,
      scrollTop: previewContainerRef.current.scrollTop,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || scale <= 1 || !previewContainerRef.current) return;
    e.preventDefault();
    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;
    previewContainerRef.current.scrollLeft = dragStartRef.current.scrollLeft - dx;
    previewContainerRef.current.scrollTop = dragStartRef.current.scrollTop - dy;
  };

  const handleMouseUp = () => setIsDragging(false);

  if (!mounted || !isOpen || !pengajuan || lampiranList.length === 0) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center p-2.5 sm:p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bukti-tindakan-modal-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#06132f]/80 backdrop-blur-md transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Box */}
      <div className="relative z-10 flex flex-col w-full max-w-5xl h-[88dvh] sm:h-[90vh] max-h-[880px] rounded-2xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xl overflow-hidden animate-fade-up">
        {/* 1. Header Modal */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="hidden sm:flex w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 items-center justify-center shrink-0">
              <FileCheck className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800">
                  {lampiranList.length} Bukti Tindakan
                </span>
                <span className="text-xs font-bold text-[#1d68f6] dark:text-blue-400">
                  #{pengajuan.kodePengajuan}
                </span>
                <span className="hidden sm:inline text-xs text-slate-400">•</span>
                <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
                  Pemohon: <strong className="text-navy-900 dark:text-slate-200">{pengajuan.tamu.nama}</strong>
                </span>
              </div>
              <h3
                id="bukti-tindakan-modal-title"
                className="font-brand font-bold text-sm sm:text-base text-navy-900 dark:text-white leading-tight truncate mt-0.5"
              >
                Pratinjau &amp; Unduh Bukti Penyelesaian Layanan
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {lampiranList.length > 1 && (
              <button
                type="button"
                onClick={handleDownloadAll}
                disabled={downloadingId !== null}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition cursor-pointer disabled:opacity-60"
                title="Unduh seluruh berkas bukti tindakan"
              >
                {downloadingId === "ALL" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">Unduh Semua ({lampiranList.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 flex items-center justify-center transition cursor-pointer"
              title="Tutup Modal"
              aria-label="Tutup modal"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* 2. Catatan Petugas (Jika Ada) */}
        {pengajuan.catatanPetugas && (
          <div className="px-4 sm:px-6 py-2.5 bg-slate-50/90 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 shrink-0">
            <span className="font-bold text-navy-900 dark:text-white mr-1.5">
              Catatan Petugas:
            </span>
            <span className="line-clamp-2">{pengajuan.catatanPetugas}</span>
          </div>
        )}

        {/* 3. Daftar Kartu Berkas (Pilih Pratinjau & Tombol Unduh per Berkas) */}
        <div className="px-4 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
            {lampiranList.map((file, idx) => {
              const isSelected = idx === selectedIndex;
              const fileIsPdf = isPdfLampiran(file);
              const isDownloadingThis = downloadingId === file.id;

              return (
                <div
                  key={file.id}
                  onClick={() => handleSelectFile(idx)}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-2.5 min-w-[240px] max-w-[320px] shrink-0 transition cursor-pointer ${
                    isSelected
                      ? "border-brand-orange bg-orange-50/60 dark:bg-orange-950/25 shadow-2xs"
                      : "border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {fileIsPdf ? (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-extrabold text-[11px]">
                        PDF
                      </div>
                    ) : (
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-700 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                        <img
                          src={file.url}
                          alt={file.namaFile}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-bold truncate ${
                          isSelected
                            ? "text-brand-orange dark:text-orange-400"
                            : "text-navy-900 dark:text-white"
                        }`}
                        title={file.namaFile}
                      >
                        {file.namaFile}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        {formatLampiranSize(file.ukuranFile)} • {fileIsPdf ? "Dokumen PDF" : "Gambar"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectFile(idx);
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg border transition cursor-pointer ${
                        isSelected
                          ? "border-brand-orange bg-brand-orange text-white"
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                      }`}
                      title="Lihat Pratinjau"
                      aria-label={`Pratinjau ${file.namaFile}`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadSingle(file);
                      }}
                      disabled={isDownloadingThis}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer disabled:opacity-50"
                      title={`Unduh ${file.namaFile}`}
                      aria-label={`Unduh ${file.namaFile}`}
                    >
                      {isDownloadingThis ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Toolbar Kontrol Pratinjau Berkas Aktif */}
        {activeItem && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 text-xs shrink-0 select-none">
            <div className="flex items-center gap-2 min-w-0">
              {activeIsPdf ? (
                <FileText className="w-4 h-4 text-sky-600 shrink-0" />
              ) : (
                <ImageIcon className="w-4 h-4 text-brand-orange shrink-0" />
              )}
              <span className="font-bold text-navy-900 dark:text-white truncate max-w-[160px] sm:max-w-xs">
                {activeItem.namaFile}
              </span>

              {activeIsPdf && !pdfFallbackIframe && (
                <div className="flex items-center gap-1 ml-2">
                  <button
                    type="button"
                    disabled={pdfPage <= 1 || pdfLoading}
                    onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    title="Halaman Sebelumnya"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-1.5">
                    Hal {pdfPage} / {pdfTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pdfPage >= pdfTotalPages || pdfLoading}
                    onClick={() => setPdfPage((p) => Math.min(pdfTotalPages, p + 1))}
                    className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    title="Halaman Selanjutnya"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Zoom Controls */}
              {(!activeIsPdf || !pdfFallbackIframe) && (
                <>
                  <button
                    type="button"
                    disabled={scale <= 0.5}
                    onClick={() => setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    title="Perkecil"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 w-10 text-center">
                    {Math.round(scale * 100)}%
                  </span>
                  <button
                    type="button"
                    disabled={scale >= 2.5}
                    onClick={() => setScale((s) => Math.min(2.5, +(s + 0.25).toFixed(2)))}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    title="Perbesar"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  {scale !== 1 && (
                    <button
                      type="button"
                      onClick={() => setScale(1)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                      title="Reset Ukuran"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}

              {/* Buka Tab Baru */}
              <a
                href={activeItem.url}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 transition"
                title="Buka Berkas di Tab Baru"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              {/* Unduh Berkas Aktif */}
              <button
                type="button"
                onClick={() => handleDownloadSingle(activeItem)}
                disabled={downloadingId === activeItem.id}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#ff7a1a] to-[#f26a0f] text-white text-xs font-bold shadow-cta hover:brightness-110 transition cursor-pointer disabled:opacity-60"
                title={`Unduh ${activeItem.namaFile}`}
              >
                {downloadingId === activeItem.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Unduh</span>
              </button>
            </div>
          </div>
        )}

        {/* 5. Area Utama Pratinjau Gambar / PDF */}
        <div
          ref={previewContainerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`relative flex-1 overflow-auto bg-slate-100 dark:bg-slate-950/80 p-3 sm:p-5 flex ${
            scale > 1 ? "cursor-grab active:cursor-grabbing select-none" : "items-center justify-center"
          }`}
        >
          {activeItem && !activeIsPdf && (
            <div className="m-auto flex items-center justify-center">
              <img
                src={activeItem.url}
                alt={activeItem.namaFile}
                style={{
                  transform: scale !== 1 ? `scale(${scale})` : undefined,
                  transformOrigin: "center top",
                }}
                className="max-h-[56vh] max-w-full rounded-xl shadow-lg border border-slate-200 dark:border-slate-800 bg-white object-contain transition-transform duration-150"
              />
            </div>
          )}

          {activeItem && activeIsPdf && (
            <>
              {pdfLoading && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/75 dark:bg-slate-950/75 text-navy-900 dark:text-white">
                  <RefreshCw className="w-6 h-6 text-brand-orange animate-spin" />
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Memuat dokumen PDF...
                  </span>
                </div>
              )}

              {pdfFallbackIframe ? (
                <iframe
                  src={activeItem.url}
                  title={activeItem.namaFile}
                  className="w-full h-full min-h-[380px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : (
                <div className="m-auto bg-white rounded-xl shadow-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <canvas ref={pdfCanvasRef} className="block" />
                </div>
              )}
            </>
          )}

          {!activeItem && (
            <div className="text-center text-slate-400 space-y-2 m-auto">
              <AlertCircle className="w-8 h-8 mx-auto" />
              <p className="text-xs">Tidak ada berkas bukti tindakan untuk ditampilkan.</p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
