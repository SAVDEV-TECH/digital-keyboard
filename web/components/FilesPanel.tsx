"use client";

import { useRef, useState } from "react";
import { triggerHaptic } from "@/lib/settings";
import { getAgentHttpBaseUrl } from "@/lib/socket";

interface FilesPanelProps {
  sessionToken: string | null;
}

interface UploadedRecord {
  name: string;
  size: number;
  size_label: string;
  received_at: string;
}

interface UploadProgress {
  fileName: string;
  percent: number;
  index: number;
  total: number;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FilesPanel({ sessionToken }: FilesPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [recentFiles, setRecentFiles] = useState<UploadedRecord[]>([]);
  const [statusMessage, setStatusMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const uploadSingleFile = (
    file: File,
    index: number,
    total: number,
  ): Promise<UploadedRecord> => {
    return new Promise((resolve, reject) => {
      if (!sessionToken) {
        reject(new Error("Not connected to laptop."));
        return;
      }
      const xhr = new XMLHttpRequest();
      const base = getAgentHttpBaseUrl();
      xhr.open("POST", `${base}/api/upload`);
      xhr.setRequestHeader("Authorization", `Bearer ${sessionToken}`);
      xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
      xhr.setRequestHeader(
        "Content-Type",
        file.type || "application/octet-stream",
      );

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
          setProgress({ fileName: file.name, percent: pct, index, total });
        }
      };

      xhr.onload = () => {
        try {
          const body = JSON.parse(xhr.responseText || "{}");
          if (xhr.status >= 200 && xhr.status < 300 && body.ok && body.file) {
            resolve(body.file as UploadedRecord);
          } else {
            reject(new Error(body.message || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => {
        reject(new Error("Network error while sending file."));
      };

      xhr.send(file);
    });
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      return;
    }
    const files = Array.from(fileList);
    setStatusMessage(null);
    triggerHaptic(12);

    let sentCount = 0;
    let lastError: string | null = null;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setProgress({
        fileName: file.name,
        percent: 0,
        index: i + 1,
        total: files.length,
      });
      try {
        const record = await uploadSingleFile(file, i + 1, files.length);
        setRecentFiles((prev) => [record, ...prev].slice(0, 15));
        sentCount += 1;
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Upload failed.";
      }
    }

    setProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (photoInputRef.current) photoInputRef.current.value = "";

    if (lastError && sentCount === 0) {
      setStatusMessage({ ok: false, text: lastError });
    } else if (lastError) {
      setStatusMessage({
        ok: false,
        text: `Sent ${sentCount}/${files.length} files. Error: ${lastError}`,
      });
    } else {
      triggerHaptic(18);
      setStatusMessage({
        ok: true,
        text:
          sentCount === 1
            ? "Sent 1 file to Downloads\\DigitalKeyboard."
            : `Sent ${sentCount} files to Downloads\\DigitalKeyboard.`,
      });
    }
  };

  const isUploading = progress !== null;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-zinc-100">
            Send Files &amp; Photos to Laptop
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Saved to <span className="font-mono">Downloads\DigitalKeyboard</span> over
            Wi-Fi (up to 100 MB per file).
          </p>
        </div>

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          aria-label="Choose photos or videos"
          onChange={(e) => handleFilesSelected(e.target.files)}
          className="hidden"
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          aria-label="Choose any files"
          onChange={(e) => handleFilesSelected(e.target.files)}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isUploading || !sessionToken}
            onClick={() => photoInputRef.current?.click()}
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl bg-emerald-600 text-white transition-transform active:scale-[0.98] active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            <span aria-hidden="true" className="text-xl">
              🖼
            </span>
            <span className="text-xs font-semibold">Send Photos</span>
          </button>

          <button
            type="button"
            disabled={isUploading || !sessionToken}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-zinc-700 bg-zinc-900 text-zinc-100 transition-transform active:scale-[0.98] active:bg-zinc-800 disabled:opacity-40"
          >
            <span aria-hidden="true" className="text-xl">
              📁
            </span>
            <span className="text-xs font-semibold">Send Any File</span>
          </button>
        </div>

        {/* Upload progress bar */}
        {progress && (
          <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="truncate font-medium text-zinc-200">
                Sending ({progress.index}/{progress.total}): {progress.fileName}
              </span>
              <span className="ml-2 shrink-0 font-mono text-emerald-400">
                {progress.percent}%
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        )}

        {statusMessage && (
          <p
            role="status"
            className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
              statusMessage.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-red-500/30 bg-red-500/10 text-red-300"
            }`}
          >
            {statusMessage.text}
          </p>
        )}
      </div>

      {/* Recently sent files */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Sent This Session ({recentFiles.length})
        </span>
        {recentFiles.length === 0 ? (
          <p className="mt-2 text-xs text-zinc-500">
            Files you send appear here. Click &ldquo;Downloads&rdquo; in the laptop window
            or tray menu to open the folder.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5">
            {recentFiles.map((file, idx) => (
              <li
                key={`${file.name}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-zinc-200">
                  ✓ {file.name}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                  {file.size_label || formatSize(file.size)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
