"use client";

/** Downloads the numbers behind a chart or table as a CSV (semicolons, so Excel NL opens it in columns). */
export function CsvButton({ filename, rows }: { filename: string; rows: (string | number | null)[][] }) {
  const download = () => {
    const cell = (v: string | number | null) => {
      const s = v === null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v;
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = "﻿" + rows.map((r) => r.map(cell).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <button type="button" onClick={download} className="no-print text-xs text-wine/50 hover:text-burgundy" title="Download als CSV">
      CSV
    </button>
  );
}
