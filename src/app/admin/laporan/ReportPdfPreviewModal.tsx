"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Lock,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

interface ReportPdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  pdfBytes: Uint8Array | null;
  isGenerating?: boolean;
  title: string;
  subtitle?: string;
}

const MIN_SCALE = 0.75;
const MAX_SCALE = 2.5;
const MAX_BASE_WIDTH = 1060;

interface PdfCanvasPageProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  aspectRatio: number;
  scrollRoot: HTMLElement | null;
}

function PdfCanvasPage({
  pdfDoc,
  pageNumber,
  width,
  aspectRatio,
  scrollRoot,
}: PdfCanvasPageProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [isNear, setIsNear] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [pageRatio, setPageRatio] = useState(aspectRatio);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNear(true);
          observer.disconnect();
        }
      },
      { root: scrollRoot, rootMargin: "900px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (!isNear || !pdfDoc || width <= 0) return;
    let cancelled = false;

    async function render() {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
        }
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        setPageRatio(baseViewport.height / baseViewport.width);

        const cssScale = width / baseViewport.width;
        const viewport = page.getViewport({ scale: cssScale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2.5);

        const canvas = canvasRef.current;
        if (!canvas) return;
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
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) setRendered(true);
      } catch (err: unknown) {
        if (
          (err as { name?: string } | null)?.name !==
          "RenderingCancelledException"
        ) {
          console.warn(
            `[ReportPdfPreviewModal] Gagal merender halaman ${pageNumber}:`,
            err
          );
        }
      }
    }

    render();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
      }
    };
  }, [isNear, pdfDoc, pageNumber, width]);

  return (
    <div
      ref={wrapperRef}
      data-page={pageNumber}
      onContextMenu={(e) => e.preventDefault()}
      className="relative mx-auto bg-white rounded-xl shadow-[0_12px_32px_-12px_rgb(11_42_107/0.35)] border border-slate-200 dark:border-slate-700 overflow-hidden select-none"
      style={{ width, height: Math.floor(width * pageRatio) }}
    >
      {!rendered && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-50 text-slate-400">
          <RefreshCw className="w-5 h-5 animate-spin text-brand-orange" />
          <span className="text-[11px] font-semibold">
            Merender halaman {pageNumber}...
          </span>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="block select-none pointer-events-none"
        aria-label={`Pratinjau halaman ${pageNumber}`}
      />
    </div>
  );
}

export function ReportPdfPreviewModal({
  isOpen,
  onClose,
  pdfBytes,
  isGenerating = false,
  title,
  subtitle = "Dokumen Resmi BBPOM di Palembang",
}: ReportPdfPreviewModalProps) {
  const [mounted, setMounted] = useState(false);
  const modalBoxRef = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [aspectRatio, setAspectRatio] = useState(0.707); // Default A4 Landscape
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [scale, setScale] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Drag-to-pan ketika dokumen sedang di-zoom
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

  // Kunci scroll body + blokir shortcut simpan/cetak (Ctrl+S, Ctrl+P) & tutup via ESC
  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        onClose();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "s" || e.key.toLowerCase() === "p")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  // Muat PDF dari Uint8Array di memori tanpa mengekspos URL unduhan
  useEffect(() => {
    if (!isOpen || !pdfBytes || isGenerating) {
      if (!isOpen) {
        setPdfDoc(null);
        setNumPages(0);
        setCurrentPage(1);
        setScale(1);
        setError(null);
      }
      return;
    }

    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;

    async function loadFromBytes(bytes: Uint8Array) {
      setLoadingPdf(true);
      setError(null);
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);

      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        // Salin buffer (.slice()) agar ArrayBuffer asli di state tidak ter-detach oleh worker
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
        loadedDoc = doc;

        if (cancelled) {
          doc.destroy?.();
          return;
        }

        const firstPage = await doc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        if (cancelled) return;

        setAspectRatio(vp.height / vp.width);
        setPdfDoc(doc);
        setNumPages(doc.numPages || 1);
        setLoadingPdf(false);
      } catch (err: unknown) {
        console.error("[ReportPdfPreviewModal] Gagal memuat pratinjau PDF:", err);
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Gagal merender pratinjau dokumen PDF."
          );
          setLoadingPdf(false);
        }
      }
    }

    loadFromBytes(pdfBytes);

    return () => {
      cancelled = true;
      loadedDoc?.destroy?.();
    };
  }, [isOpen, pdfBytes, isGenerating, reloadKey]);

  // Pantau lebar area scroll untuk auto-fit responsif
  useEffect(() => {
    if (!scrollEl || !isOpen) return;
    const update = () => setContainerWidth(scrollEl.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(scrollEl);
    return () => observer.disconnect();
  }, [scrollEl, isOpen]);

  // Pantau status fullscreen
  useEffect(() => {
    const onChange = () =>
      setIsFullscreen(document.fullscreenElement === modalBoxRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const handleScroll = useCallback(() => {
    if (!scrollEl) return;
    const pages = scrollEl.querySelectorAll<HTMLElement>("[data-page]");
    const anchor = scrollEl.scrollTop + scrollEl.clientHeight * 0.35;
    let active = 1;
    pages.forEach((el) => {
      if (el.offsetTop <= anchor) active = Number(el.dataset.page);
    });
    setCurrentPage(active);
  }, [scrollEl]);

  const goToPage = (page: number) => {
    if (!scrollEl) return;
    const target = Math.min(Math.max(1, page), numPages || 1);
    const el = scrollEl.querySelector<HTMLElement>(`[data-page="${target}"]`);
    if (el) scrollEl.scrollTo({ top: el.offsetTop - 12, behavior: "smooth" });
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await modalBoxRef.current?.requestFullscreen();
      }
    } catch {
      // Abaikan jika browser perangkat tidak mengizinkan Fullscreen API
    }
  };

  const handleCloseModal = async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {}
    }
    onClose();
  };

  // Drag-to-pan handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1 || !scrollEl) return;
    setIsDragging(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: scrollEl.scrollLeft,
      scrollTop: scrollEl.scrollTop,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || scale <= 1 || !scrollEl) return;
    e.preventDefault();
    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;
    scrollEl.scrollLeft = dragStartRef.current.scrollLeft - dx;
    scrollEl.scrollTop = dragStartRef.current.scrollTop - dy;
  };

  const handleMouseUp = () => setIsDragging(false);

  if (!mounted || !isOpen) return null;

  const isBusy = isGenerating || loadingPdf;
  const horizontalPadding = containerWidth < 640 ? 16 : 40;
  const baseWidth = Math.max(
    240,
    Math.min(MAX_BASE_WIDTH, containerWidth - horizontalPadding)
  );
  const pageWidth = Math.floor(baseWidth * scale);

  const toolbarBtn =
    "inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors";

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-2.5 sm:p-4 md:p-6 select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-pdf-preview-title"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#06132f]/80 backdrop-blur-md transition-opacity"
        onClick={handleCloseModal}
        aria-hidden="true"
      />

      {/* Modal Box */}
      <div
        ref={modalBoxRef}
        className={`relative z-10 flex flex-col bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xl overflow-hidden animate-fade-up ${
          isFullscreen
            ? "h-screen w-screen rounded-none"
            : "w-full max-w-6xl h-[86dvh] sm:h-[90vh] max-h-[920px] rounded-2xl sm:rounded-3xl"
        }`}
      >
        {/* Header Modal (Tanpa Tombol Unduh / Buka Tab Baru) */}
        <div className="flex items-center justify-between gap-3 px-3.5 sm:px-6 py-3 sm:py-4 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
            <div className="hidden sm:flex w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff8a1f] to-[#f26a0f] text-white items-center justify-center shrink-0 shadow-cta">
              <Eye className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold bg-orange-100 dark:bg-orange-500/20 text-brand-orange-600 dark:text-orange-400">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Pratinjau Hanya Baca</span>
                </span>
                <span className="hidden sm:inline text-xs text-slate-400 dark:text-slate-500">
                  •
                </span>
                <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 font-medium truncate">
                  {subtitle}
                </span>
              </div>
              <h3
                id="report-pdf-preview-title"
                className="font-brand font-bold text-xs sm:text-base text-navy-900 dark:text-white leading-tight truncate mt-0.5"
                title={title}
              >
                {title}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleFullscreen}
              className="hidden sm:inline-flex w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 items-center justify-center transition-all cursor-pointer"
              title={isFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}
              aria-label={isFullscreen ? "Keluar layar penuh" : "Layar penuh"}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleCloseModal}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 flex items-center justify-center transition-all cursor-pointer"
              title="Tutup Pratinjau"
              aria-label="Tutup pratinjau"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Toolbar Kontrol Halaman & Zoom */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 text-xs shrink-0">
          {/* Navigasi Halaman */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className={toolbarBtn}
              onClick={() => goToPage(currentPage - 1)}
              disabled={isBusy || !!error || currentPage <= 1}
              aria-label="Halaman sebelumnya"
              title="Halaman sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-300 min-w-[78px] text-center">
              {isBusy ? "Memuat..." : `Hal ${currentPage} / ${numPages || 1}`}
            </span>
            <button
              type="button"
              className={toolbarBtn}
              onClick={() => goToPage(currentPage + 1)}
              disabled={isBusy || !!error || currentPage >= numPages}
              aria-label="Halaman selanjutnya"
              title="Halaman selanjutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Kontrol Zoom */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className={toolbarBtn}
              onClick={() =>
                setScale((s) => Math.max(MIN_SCALE, +(s - 0.25).toFixed(2)))
              }
              disabled={isBusy || !!error || scale <= MIN_SCALE}
              aria-label="Perkecil tampilan"
              title="Perkecil (-)"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-[11px] sm:text-xs font-bold text-slate-600 dark:text-slate-300 w-11 text-center">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              className={toolbarBtn}
              onClick={() =>
                setScale((s) => Math.min(MAX_SCALE, +(s + 0.25).toFixed(2)))
              }
              disabled={isBusy || !!error || scale >= MAX_SCALE}
              aria-label="Perbesar tampilan"
              title="Perbesar (+)"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {scale !== 1 && (
              <button
                type="button"
                className={toolbarBtn}
                onClick={() => setScale(1)}
                aria-label="Reset ukuran normal"
                title="Reset Ukuran Normal"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Area Canvas Dokumen */}
        <div
          ref={setScrollEl}
          onScroll={handleScroll}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`relative flex-1 overflow-auto bg-slate-100 dark:bg-slate-950/80 ${
            scale > 1 ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          {isBusy && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xs text-navy-900 dark:text-white">
              <RefreshCw className="w-7 h-7 text-brand-orange animate-spin" />
              <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                {isGenerating
                  ? "Menyusun dokumen laporan PDF resmi..."
                  : "Memuat pratinjau halaman PDF..."}
              </p>
            </div>
          )}

          {error && !isBusy && (
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <div className="max-w-md p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-900 shadow-lg text-center space-y-3">
                <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
                <h4 className="font-bold text-sm text-navy-900 dark:text-white">
                  Gagal Menampilkan Pratinjau PDF
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Terjadi kendala saat menampilkan pratinjau dokumen laporan. Silakan muat ulang pratinjau.
                </p>
                <div className="flex items-center justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Muat Ulang</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {pdfDoc && !error && !isGenerating && containerWidth > 0 && (
            <div className="flex flex-col gap-4 sm:gap-6 py-4 sm:py-6 px-2 sm:px-5 w-max min-w-full">
              {Array.from({ length: numPages }, (_, i) => (
                <PdfCanvasPage
                  key={`preview-page-${i + 1}`}
                  pdfDoc={pdfDoc}
                  pageNumber={i + 1}
                  width={pageWidth}
                  aspectRatio={aspectRatio}
                  scrollRoot={scrollEl}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer Info Bar */}
        <div className="hidden sm:flex items-center justify-between gap-2 px-6 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 truncate">
            <FileText className="w-3.5 h-3.5 text-brand-orange shrink-0" />
            <span className="font-semibold text-navy-900 dark:text-slate-200 truncate">
              AMPERA — Balai Besar POM di Palembang
            </span>
            <span>•</span>
            <span className="text-slate-400 truncate">
              Format A4 Landscape
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
            <Lock className="w-3 h-3" />
            <span>Unduhan dinonaktifkan pada menu Laporan Pelayanan</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
