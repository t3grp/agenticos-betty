"""CSV and XLSX ingestion: every chunk names its file, sheet and columns.

The workbooks here are synthetic: two sheets, a header row and 5,000 data rows,
built in the test. No client file is used.
"""

import io
from pathlib import Path

import pytest
from openpyxl import Workbook

from app.services.rag.config import RAGSettings
from app.services.rag.documents import DocumentProcessor, SpreadsheetDocumentParser
from app.services.rag.spreadsheets import (
    MAX_ROWS_PER_CHUNK,
    SpreadsheetLimitError,
    read_sheets,
    spreadsheet_chunks,
)

pytestmark = pytest.mark.anyio

WORKBOOK_NAME = "fy27-synthetic.xlsx"
HEADERS = ["Region", "Product", "Units", "Revenue"]
ROW_COUNT = 5000


def _synthetic_workbook() -> bytes:
    workbook = Workbook()
    orders = workbook.active
    orders.title = "Orders"
    orders.append(HEADERS)
    for number in range(1, ROW_COUNT + 1):
        orders.append([f"Region {number % 7}", f"Product {number}", number, number * 1.5])
    summary = workbook.create_sheet("Summary")
    summary.append(["Quarter", "Total revenue"])
    summary.append(["Q1", 1234.5])
    summary.append(["Q2", 2345.5])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.fixture
def workbook_path(tmp_path: Path) -> Path:
    path = tmp_path / WORKBOOK_NAME
    path.write_bytes(_synthetic_workbook())
    return path


async def test_every_chunk_of_a_workbook_names_its_sheet_and_header(workbook_path: Path) -> None:
    """A row is only findable if the chunk it sits in says what its columns are."""
    document = await SpreadsheetDocumentParser().parse(workbook_path, chunk_size=2500)

    assert document.chunked_pages
    header_line = " | ".join(HEADERS)
    for chunk in document.chunked_pages:
        text = chunk.chunk_content
        assert text.startswith(f"{WORKBOOK_NAME} / ")
        label, header, *_ = text.split("\n")
        assert label in {f"{WORKBOOK_NAME} / Orders", f"{WORKBOOK_NAME} / Summary"}
        if label.endswith("/ Orders"):
            assert header == header_line
        else:
            assert header == "Quarter | Total revenue"


async def test_a_large_sheet_keeps_every_row_across_its_chunks(workbook_path: Path) -> None:
    """5,000 rows in, 5,000 rows out: none dropped at a chunk boundary, none repeated."""
    document = await SpreadsheetDocumentParser().parse(workbook_path, chunk_size=2500)

    orders_chunks = [
        c for c in document.chunked_pages if c.chunk_content.split("\n")[0].endswith("/ Orders")
    ]
    data_lines = [line for chunk in orders_chunks for line in chunk.chunk_content.split("\n")[2:]]
    assert len(data_lines) == ROW_COUNT
    assert data_lines[0].startswith("Region 1 | Product 1 | 1 | 1.5")
    assert data_lines[-1].startswith(
        f"Region {ROW_COUNT % 7} | Product {ROW_COUNT} | {ROW_COUNT} |"
    )
    assert all(len(chunk.chunk_content) <= 2500 for chunk in document.chunked_pages)


async def test_no_chunk_carries_more_rows_than_the_cap(workbook_path: Path) -> None:
    document = await SpreadsheetDocumentParser().parse(workbook_path, chunk_size=2500)

    for chunk in document.chunked_pages or []:
        assert len(chunk.chunk_content.split("\n")) - 2 <= MAX_ROWS_PER_CHUNK


async def test_both_sheets_are_read_in_workbook_order(workbook_path: Path) -> None:
    sheets = read_sheets(".xlsx", workbook_path.read_bytes())

    assert [sheet.name for sheet in sheets] == ["Orders", "Summary"]
    assert sheets[1].rows == [["Quarter", "Total revenue"], ["Q1", "1234.5"], ["Q2", "2345.5"]]


async def test_a_sheet_with_only_a_header_stays_searchable() -> None:
    """Column names with no rows yet still say what the sheet is for."""
    chunks = spreadsheet_chunks("plan.csv", read_sheets(".csv", b"Owner,Budget\n"), 2500)
    assert chunks == [(1, "plan.csv / CSV\nOwner | Budget")]


async def test_csv_with_semicolons_reads_its_columns(tmp_path: Path) -> None:
    path = tmp_path / "budget.csv"
    path.write_bytes(b"Team;Spend\nSales;1,5\nOps;2,0\n")

    document = await SpreadsheetDocumentParser().parse(path, chunk_size=2500)

    assert len(document.chunked_pages or []) == 1
    text = document.chunked_pages[0].chunk_content  # type: ignore[index]
    assert text == "budget.csv / CSV\nTeam | Spend\nSales | 1,5\nOps | 2,0"


async def test_a_long_row_is_cut_inside_its_own_chunk_not_split_from_its_header() -> None:
    sheets = read_sheets(".csv", ("H1,H2\n" + "x" * 5000 + ",y\n").encode())
    chunks = spreadsheet_chunks("wide.csv", sheets, 2500)

    assert len(chunks) == 1
    text = chunks[0][1]
    assert text.startswith("wide.csv / CSV\nH1 | H2\n")
    assert len(text) <= 2500


async def test_an_over_size_sheet_is_refused_not_truncated() -> None:
    """A half-read spreadsheet answers questions from a file it never finished."""
    from app.services.rag import spreadsheets

    original = spreadsheets.MAX_CELLS
    spreadsheets.MAX_CELLS = 10
    try:
        with pytest.raises(SpreadsheetLimitError, match="split it into smaller files"):
            read_sheets(".csv", b"a,b,c,d\n1,2,3,4\n5,6,7,8\n")
    finally:
        spreadsheets.MAX_CELLS = original


async def test_a_corrupt_workbook_is_refused_without_its_contents(tmp_path: Path) -> None:
    path = tmp_path / "broken.xlsx"
    path.write_bytes(b"secret customer rows, not a zip")

    with pytest.raises(ValueError) as excinfo:
        await SpreadsheetDocumentParser().parse(path, chunk_size=2500)

    assert str(excinfo.value) == "broken.xlsx could not be read as a spreadsheet"


async def test_process_file_chunks_a_csv_itself_rather_than_splitting_it(tmp_path: Path) -> None:
    """The generic splitter would cut the header off every chunk after the first."""
    path = tmp_path / "rows.csv"
    rows = "\n".join(f"Name {n},Value {n}" for n in range(400))
    path.write_text("Name,Value\n" + rows)

    processor = DocumentProcessor(RAGSettings())
    document = await processor.process_file(path)

    chunks = document.chunked_pages or []
    assert len(chunks) > 1
    assert all(chunk.chunk_content.startswith("rows.csv / CSV\nName | Value\n") for chunk in chunks)


async def test_process_file_refuses_a_csv_with_no_rows(tmp_path: Path) -> None:
    path = tmp_path / "empty.csv"
    path.write_text("\n\n")

    processor = DocumentProcessor(RAGSettings())
    with pytest.raises(ValueError, match="has no rows to index"):
        await processor.process_file(path)


def test_a_sheet_with_no_saved_formula_results_is_left_out_with_a_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """`data_only` reads a formula without a saved result as empty; the sheet must not vanish silently."""
    import logging

    from app.services.rag.spreadsheets import read_sheets

    workbook = Workbook()
    calc = workbook.active
    calc.title = "Calc"
    calc["A1"] = "=B1+1"
    data = workbook.create_sheet("Data")
    data.append(["Name"])
    data.append(["Ada"])
    buffer = io.BytesIO()
    workbook.save(buffer)

    with caplog.at_level(logging.WARNING, logger="app.services.rag.spreadsheets"):
        sheets = read_sheets(".xlsx", buffer.getvalue())

    assert [sheet.name for sheet in sheets] == ["Data"]
    assert "Sheet 1 of a workbook has no readable values" in caplog.text
