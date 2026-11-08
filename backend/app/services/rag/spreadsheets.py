"""Spreadsheets read as retrieval chunks, each one naming its file, sheet and columns.

A spreadsheet split by the generic splitter loses its meaning after the first
chunk: the rows that follow carry no column names, so a search for a value finds
bare rows such as "Row 27" and nothing says what they describe. Here every chunk
starts with `<file> / <sheet>` and the sheet's header row, then a block of rows.
The chunk is the unit that is embedded and cited, so each one has to stand alone.

Only pure functions live here; `SpreadsheetDocumentParser` in `documents.py` wraps
them into a `Document`. The XLSX cell budget mirrors `file_upload.py`'s
`_XLSX_MAX_CELLS`, and both read through `safe_unzip`.
"""

import csv
import io
import logging
from dataclasses import dataclass
from typing import Any

from app.services.office_archive import safe_unzip

logger = logging.getLogger(__name__)

MAX_ROWS_PER_CHUNK = 40
"""Most data rows one chunk carries, whatever their length.

Short rows would otherwise fill a chunk with dozens of lines of numbers that
embed as one vague blur; a cap keeps each chunk about one readable block.
"""

MAX_CELLS = 1_000_000
"""How many cells one workbook or CSV may hold before it is refused, not truncated.

A partial index of a spreadsheet answers questions about a file that was half
read, so an over-size file is refused with its limit named.
"""


class SpreadsheetLimitError(ValueError):
    """A refusal this module wrote itself, safe to show a user as it stands."""


CELL_SEPARATOR = " | "
LABEL_SHARE = 4
"""The `<file> / <sheet>` label may take at most a quarter of a chunk."""

CSV_SHEET_NAME = "CSV"


@dataclass(frozen=True)
class Sheet:
    """One sheet: its name and its non-empty rows, with the header as `rows[0]`."""

    name: str
    rows: list[list[str]]


def _clean_row(values: Any) -> list[str]:
    """Cells as text, with trailing blanks dropped, so a row of nothing is `[]`."""
    cells = ["" if value is None else str(value).strip() for value in values]
    while cells and cells[-1] == "":
        cells.pop()
    return cells


def _csv_sheets(data: bytes) -> list[Sheet]:
    text = data.decode("utf-8-sig", errors="replace")
    try:
        dialect: Any = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows: list[list[str]] = []
    cells = 0
    for raw in csv.reader(io.StringIO(text), dialect):
        cells += max(len(raw), 1)
        if cells > MAX_CELLS:
            raise SpreadsheetLimitError(
                f"CSV has more than {MAX_CELLS} cells; split it into smaller files"
            )
        cleaned = _clean_row(raw)
        if cleaned:
            rows.append(cleaned)
    return [Sheet(CSV_SHEET_NAME, rows)] if rows else []


def _xlsx_sheets(data: bytes) -> list[Sheet]:
    from openpyxl import load_workbook

    workbook: Any = load_workbook(safe_unzip(data), read_only=True, data_only=True)
    try:
        sheets: list[Sheet] = []
        cells = 0
        for worksheet_number, worksheet in enumerate(workbook.worksheets, start=1):
            # A declared `<dimension>` is attacker-chosen and openpyxl pads rows to it.
            worksheet.reset_dimensions()
            rows: list[list[str]] = []
            for values in worksheet.iter_rows(values_only=True):
                cells += max(len(values), 1)
                if cells > MAX_CELLS:
                    raise SpreadsheetLimitError(
                        f"Workbook has more than {MAX_CELLS} cells; split it into smaller files"
                    )
                cleaned = _clean_row(values)
                if cleaned:
                    rows.append(cleaned)
            if rows:
                sheets.append(Sheet(worksheet.title, rows))
            else:
                # `data_only=True` reads a formula with no saved result as empty, so a sheet
                # built only of such formulas would vanish; say so rather than drop it silently.
                logger.warning(
                    "Sheet %d of a workbook has no readable values and is left out; "
                    "formulas saved without a result read as empty",
                    worksheet_number,
                )
        return sheets
    finally:
        workbook.close()


def read_sheets(suffix: str, data: bytes) -> list[Sheet]:
    """Every non-empty sheet of a `.csv` or `.xlsx`, in workbook order.

    A workbook's second sheet is usually where the data is, so every sheet is read.
    Sheets with no non-empty cell are left out.
    """
    if suffix == ".csv":
        return _csv_sheets(data)
    if suffix == ".xlsx":
        return _xlsx_sheets(data)
    raise SpreadsheetLimitError(f"Not a spreadsheet: {suffix}")


def sheet_text(sheet: Sheet) -> str:
    """The whole sheet as lines, header first. Used as the page text, not for chunks."""
    return "\n".join(CELL_SEPARATOR.join(row) for row in sheet.rows)


def _cut(line: str, limit: int) -> str:
    return line if len(line) <= limit else line[: max(limit - 1, 0)] + "…"


def spreadsheet_chunks(
    file_name: str, sheets: list[Sheet], chunk_size: int
) -> list[tuple[int, str]]:
    """Chunk each sheet into blocks, every block led by its label and header row.

    Returns `(sheet_number, text)` pairs, sheet numbers counted from 1. A sheet with
    a header and no data rows still yields one chunk, so its columns are searchable.
    Each chunk is at most `chunk_size` characters: rows are added while they fit and
    at most `MAX_ROWS_PER_CHUNK` go in one chunk. A single row too long to share a
    chunk is cut, rather than being split across two chunks that each lack the row.
    """
    chunks: list[tuple[int, str]] = []
    for number, sheet in enumerate(sheets, start=1):
        label = f"{file_name} / {sheet.name}"
        label = _cut(label, chunk_size // LABEL_SHARE)
        prefix = label + "\n"
        header_names = [
            cell or f"column {position}" for position, cell in enumerate(sheet.rows[0], start=1)
        ]
        header = CELL_SEPARATOR.join(header_names)
        header = _cut(header, (chunk_size - len(prefix)) // 2)
        head = prefix + header

        lines = [CELL_SEPARATOR.join(row) for row in sheet.rows[1:]]
        if not lines:
            chunks.append((number, head))
            continue

        index = 0
        while index < len(lines):
            block: list[str] = []
            size = len(head)
            while index < len(lines) and len(block) < MAX_ROWS_PER_CHUNK:
                room = chunk_size - size - 1
                line = lines[index]
                if len(line) > room:
                    if block:
                        break
                    line = _cut(line, room)
                block.append(line)
                size += len(line) + 1
                index += 1
            chunks.append((number, head + "\n" + "\n".join(block)))
    return chunks
