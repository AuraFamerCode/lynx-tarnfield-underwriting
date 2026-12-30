#!/usr/bin/env python3
"""
Generates the fictional sample submission packages for Tarnfield Commercial Insurance:
ACORD-style application PDFs, statements of values (XLSX), loss runs (PDF),
financial summaries (PDF) and broker covering notes, plus scripts/sample-manifest.json.

Everything here is fictional sample data. Run: python3 scripts/generate_samples.py
"""
import hashlib
import json
import os
from datetime import datetime, timezone

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.platypus import (BaseDocTemplate, Frame, PageTemplate,
                                Paragraph, Spacer, Table, TableStyle, Preformatted, PageBreak)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLES = os.path.join(ROOT, "public", "samples")
os.makedirs(SAMPLES, exist_ok=True)

INK = colors.HexColor("#16231F")
MUTED = colors.HexColor("#6B7280")
RULE = colors.HexColor("#D6D1C6")
ACCENT = colors.HexColor("#1E4D3F")

ss = getSampleStyles = getSampleStyleSheet()
S_BRAND = ParagraphStyle("brand", parent=ss["Normal"], fontName="Helvetica-Bold", fontSize=8.5,
                         textColor=ACCENT, spaceAfter=2, leading=11)
S_TITLE = ParagraphStyle("title", parent=ss["Normal"], fontName="Helvetica-Bold", fontSize=15,
                         textColor=INK, leading=19, spaceAfter=2)
S_SUB = ParagraphStyle("sub", parent=ss["Normal"], fontName="Helvetica", fontSize=8.5,
                       textColor=MUTED, leading=12, spaceAfter=10)
S_H2 = ParagraphStyle("h2", parent=ss["Normal"], fontName="Helvetica-Bold", fontSize=9,
                      textColor=ACCENT, spaceBefore=10, spaceAfter=4, leading=12)
S_BODY = ParagraphStyle("body", parent=ss["Normal"], fontName="Helvetica", fontSize=9,
                        textColor=INK, leading=13, spaceAfter=2)
S_SMALL = ParagraphStyle("small", parent=ss["Normal"], fontName="Helvetica", fontSize=7.5,
                         textColor=MUTED, leading=10)
S_MONO = ParagraphStyle("mono", parent=ss["Normal"], fontName="Courier", fontSize=7.6,
                        textColor=INK, leading=11)


def esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def pdf_header_footer(canvas, doc):
    canvas.saveState()
    w, h = letter
    canvas.setStrokeColor(RULE)
    canvas.setLineWidth(0.5)
    canvas.line(0.7 * inch, h - 0.55 * inch, w - 0.7 * inch, h - 0.55 * inch)
    canvas.setFont("Helvetica", 7)
    canvas.setFillColor(MUTED)
    canvas.drawString(0.7 * inch, 0.45 * inch, doc.footer_left)
    canvas.drawRightString(w - 0.7 * inch, 0.45 * inch, f"Page {doc.page}")
    canvas.restoreState()


def build_pdf(path, footer_left, flow):
    doc = BaseDocTemplate(path, pagesize=letter,
                          leftMargin=0.7 * inch, rightMargin=0.7 * inch,
                          topMargin=0.7 * inch, bottomMargin=0.7 * inch,
                          title=os.path.basename(path), author="Broker submission package")
    doc.footer_left = footer_left
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="main")
    doc.addPageTemplates([PageTemplate(id="page", frames=[frame], onPage=pdf_header_footer)])
    doc.build(flow)


def kv_table(rows, col1=1.9 * inch, col2=5.0 * inch):
    data = [[Paragraph(f"<b>{esc(k)}</b>", S_BODY), Paragraph(esc(v) if v not in (None, "") else "—", S_BODY)] for k, v in rows]
    t = Table(data, colWidths=[col1, col2])
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.35, RULE),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def money(n):
    if n is None:
        return "—"
    return "${:,.0f}".format(n)


# ---------------------------------------------------------------------------
# PDF builders
# ---------------------------------------------------------------------------

def make_application_pdf(path, s, a):
    flow = [
        Paragraph("ACORD 125 (2016/03) — COMMERCIAL INSURANCE APPLICATION", S_BRAND),
        Paragraph(a["form_title"], S_TITLE),
        Paragraph(f"Broker submission package · {s['ref']} · Prepared {a['prepared_date']}", S_SUB),
    ]
    flow.append(Paragraph("SECTION 1 — PRODUCER", S_H2))
    flow.append(kv_table([
        ("Producer / Agency", s["broker"]["agency"]),
        ("Contact", f"{s['broker']['contactName']} · {s['broker']['email']} · {s['broker']['phone']}"),
        ("Producer Reference", a["producer_ref"]),
    ]))
    flow.append(Paragraph("SECTION 2 — APPLICANT INFORMATION", S_H2))
    flow.append(kv_table([
        ("Named Insured", a["legal_name"]),
        ("DBA / Trade Name", a.get("dba", "")),
        ("Entity Type", a["entity_type"]),
        ("Mailing Address", a["address"]),
        ("Years in Business", a["years_in_business"]),
        ("SIC / NAICS", a["naics"]),
        ("Website", a.get("website", "")),
        ("Description of Operations", a["operations"]),
        ("Annual Revenue", money(a["revenue"])),
        ("Total Payroll", money(a["payroll"])),
        ("Number of Employees", str(a["employees"])),
    ]))
    flow.append(Paragraph("SECTION 3 — COVERAGE REQUESTED", S_H2))
    cov = [
        ("Lines of Business", a["lines"]),
        ("Effective Date", a["effective_date"]),
        ("Policy Term", "12 months"),
        ("Property — Total Insured Value (as stated)", money(a.get("stated_tiv"))),
        ("Property — Deductible", a.get("property_deductible", "—")),
        ("Property — Valuation", "Replacement Cost (RC)"),
        ("Business Income", a.get("bi_text", "Included — 12 months actual loss sustained")),
        ("General Liability — Each Occurrence", a.get("gl_occ", "—")),
        ("General Liability — General Aggregate", a.get("gl_agg", "—")),
        ("General Liability — Products / Completed Ops", a.get("gl_prod", "—")),
        ("General Liability — Deductible", a.get("gl_deductible", "—")),
    ]
    if a.get("liquor"):
        cov.append(("Liquor Liability", a["liquor"]))
    if a.get("other_coverages"):
        cov.append(("Other Coverages Requested", a["other_coverages"]))
    flow.append(kv_table(cov))
    flow.append(Paragraph("SECTION 4 — PRIOR INSURANCE (MOST RECENT 5 YEARS)", S_H2))
    flow.append(kv_table([
        ("Prior Carrier", a["prior_carrier"]),
        ("Prior Policy Number", a["prior_policy"]),
        ("Prior Policy Expiration", a["prior_expiration"]),
        ("Prior Annual Premium", money(a["prior_premium"])),
        ("Reason for Change", a["reason_for_change"]),
        ("Prior Actions / Remarks", a.get("prior_actions", "None")),
    ]))
    flow.append(Paragraph("SECTION 5 — ATTACHMENTS & REMARKS", S_H2))
    for line in a["remarks"]:
        flow.append(Paragraph(esc(line), S_BODY))
    flow.append(Spacer(1, 8))
    flow.append(Paragraph(esc(a.get("schedule_note", "")), S_BODY))
    flow.append(Spacer(1, 10))
    flow.append(Paragraph("SECTION 6 — FRAUD WARNING & SIGNATURE", S_H2))
    flow.append(Paragraph(
        "Any person who knowingly and with intent to defraud any insurance company or other person files an application "
        "for insurance containing any materially false information, or conceals for the purpose of misleading, information "
        "concerning any fact material thereto, commits a fraudulent insurance act.", S_SMALL))
    flow.append(Spacer(1, 6))
    flow.append(kv_table([
        ("Completed by", f"{s['broker']['contactName']}, {s['broker']['agency']} (licensed producer)"),
        ("Date Signed", a["prepared_date"]),
    ]))
    build_pdf(path, f"{s['ref']} · {a['legal_name']} · ACORD 125 application", flow)


def make_schedule_xlsx(path, s, sch):
    wb = Workbook()
    ws = wb.active
    ws.title = "Statement of Values"
    ws["A1"] = "STATEMENT OF VALUES — SCHEDULE OF LOCATIONS AND VALUES"
    ws["A1"].font = Font(bold=True, size=12, color="1E4D3F")
    ws["A2"] = f"Named Insured: {sch['insured']}   |   Valuation date: {sch['valuation_date']}   |   Policy effective: {sch['effective']}"
    ws["A2"].font = Font(size=9, color="444444")
    ws["A3"] = f"Valuation basis: Replacement Cost (buildings, contents) / Actual Loss Sustained (business income). Prepared by {s['broker']['agency']}."
    ws["A3"].font = Font(size=8, italic=True, color="666666")
    headers = ["Loc #", "Address", "City", "State", "ZIP", "Occupancy", "Construction", "Year Built",
               "Protection", "Sq Ft", "Building ($)", "Contents ($)", "BI / EE ($)", "Total ($)", "Notes"]
    hi = 5
    for i, h in enumerate(headers, 1):
        c = ws.cell(row=hi, column=i, value=h)
        c.font = Font(bold=True, color="FFFFFF", size=9)
        c.fill = PatternFill("solid", fgColor="1E4D3F")
        c.alignment = Alignment(wrap_text=True, vertical="center")
    thin = Side(style="thin", color="D6D1C6")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    r = hi + 1
    tot_b = tot_c = tot_bi = 0
    for loc in sch["locations"]:
        vals = [loc["id"], loc["address"], loc["city"], loc["state"], loc.get("zip", ""), loc["occupancy"],
                loc.get("construction", ""), loc.get("year_built", ""), loc.get("protection", ""),
                loc.get("sqft", ""), loc.get("building"), loc.get("contents"), loc.get("bi"), None,
                loc.get("notes", "")]
        row_total = sum(v for v in (loc.get("building"), loc.get("contents"), loc.get("bi")) if isinstance(v, (int, float)))
        vals[13] = row_total if any(isinstance(v, (int, float)) for v in (loc.get("building"), loc.get("contents"), loc.get("bi"))) else None
        tot_b += loc.get("building") or 0
        tot_c += loc.get("contents") or 0
        tot_bi += loc.get("bi") or 0
        for i, v in enumerate(vals, 1):
            c = ws.cell(row=r, column=i, value=v)
            c.border = border
            c.font = Font(size=9)
            if i in (11, 12, 13, 14) and isinstance(v, (int, float)):
                c.number_format = '"$"#,##0'
        r += 1
    ws.cell(row=r, column=1, value="TOTAL").font = Font(bold=True, size=9)
    for i, v in [(11, tot_b), (12, tot_c), (13, tot_bi), (14, tot_b + tot_c + tot_bi)]:
        c = ws.cell(row=r, column=i, value=v)
        c.font = Font(bold=True, size=9)
        c.number_format = '"$"#,##0'
        c.border = border
    r += 2
    ws.cell(row=r, column=1, value=sch.get("footer", "Values exclude business interruption waiting period. Wind/hail deductible per policy form.")).font = Font(size=8, italic=True, color="666666")
    widths = [6, 24, 14, 6, 8, 20, 16, 8, 12, 8, 13, 12, 12, 13, 30]
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[ws.cell(row=hi, column=i).column_letter].width = w
    ws.row_dimensions[hi].height = 30
    ws.freeze_panes = "A6"
    wb.save(path)


def make_loss_runs_pdf(path, s, lr):
    flow = [
        Paragraph("LOSS RUN — COMMERCIAL LINES CLAIMS HISTORY", S_BRAND),
        Paragraph(lr["title"], S_TITLE),
        Paragraph(f"Prepared for {s['broker']['agency']} · Valuation date: {lr['as_of']} · Confidential", S_SUB),
        kv_table([
            ("Named Insured", lr["insured"]),
            ("Carrier", lr["carrier"]),
            ("Policy Number(s)", lr["policy"]),
            ("Policy Period(s)", lr["period"]),
            ("Lines Included", lr["lines"]),
            ("History Period", "5 years (or since inception)"),
        ]),
        Paragraph("CLAIMS DETAIL — 5 YEAR HISTORY", S_H2),
    ]
    if lr["claims"]:
        desc_w = 34
        head = f"{'Claim #':<12}{'Date of Loss':<13}{'Line':<10}{'Description':<{desc_w+1}}{'Status':<9}{'Paid':>10}{'Reserved':>11}"
        lines = [head, "-" * len(head)]
        for c in lr["claims"]:
            desc = c["description"][:desc_w]
            lines.append(f"{c['id']:<12}{c['date']:<13}{c['line']:<10}{desc:<{desc_w+1}}{c['status']:<9}{money(c['paid']):>10}{money(c['reserved']):>11}")
        flow.append(Preformatted("\n".join(lines), S_MONO))
    else:
        flow.append(Paragraph("No losses or claims reported in the past five (5) years.", S_BODY))
    flow.append(Spacer(1, 10))
    flow.append(Paragraph(esc(lr.get("remark", "Claim status verified as of valuation date. Paid amounts include indemnity and expense. Reserves are case reserves only and exclude IBNR.")), S_SMALL))
    build_pdf(path, f"{s['ref']} · {lr['insured']} · Loss run", flow)


def make_financials_pdf(path, s, fin):
    flow = [
        Paragraph("CONFIDENTIAL — FINANCIAL SUMMARY", S_BRAND),
        Paragraph(fin["title"], S_TITLE),
        Paragraph(f"Broker-prepared from management accounts · Fiscal year ended {fin['fy_end']}", S_SUB),
        kv_table([("Named Insured", fin["insured"]), ("Prepared by", s["broker"]["agency"]), ("Basis of preparation", fin.get("basis", "Management accounts — unaudited"))]),
        Paragraph("SUMMARY FINANCIALS (USD)", S_H2),
    ]
    years = fin["years"]
    data = [["Metric"] + [y["year"] for y in years]]
    for key, label in [("revenue", "Revenue"), ("ebitda", "EBITDA"), ("net_worth", "Net worth"), ("total_assets", "Total assets"), ("cash", "Cash and equivalents")]:
        data.append([label] + [money(y.get(key)) for y in years])
    t = Table(data, colWidths=[2.1 * inch] + [1.6 * inch] * len(years))
    t.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, 1), (0, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("TEXTCOLOR", (0, 0), (-1, -1), INK),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EEF2EF")),
        ("LINEBELOW", (0, 0), (-1, -1), 0.35, RULE),
        ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    flow.append(t)
    flow.append(Spacer(1, 10))
    for note in fin.get("notes", []):
        flow.append(Paragraph("• " + esc(note), S_BODY))
    build_pdf(path, f"{s['ref']} · {fin['insured']} · Financial summary", flow)


# ---------------------------------------------------------------------------
# Sample submission specifications (all fictional)
# ---------------------------------------------------------------------------

def usd(n):
    return n


SPEC = []

# 1 ── Harbor Point Retail Group LLC — clean, in appetite, quoted
SPEC.append({
    "ref": "TS-26-0141",
    "key": "harbor",
    "received_offset_min": 4 * 24 * 60 + 130,
    "broker": {"agency": "Meridian Risk Partners", "contactName": "Alicia Grant",
               "email": "agrant@meridianrisk.example", "phone": "(214) 555-0142"},
    "email": {
        "subject": "New business submission — Harbor Point Retail Group LLC — Property & GL — eff. 03/01/2027",
        "body": """Alicia —

Attached is a complete new business package for Harbor Point Retail Group, an 8-store home goods and apparel retailer operating in Texas and Oklahoma. They are moving the program at the 3/1/2027 renewal and asked us to bring it to Tarnfield.

Package includes the ACORD application, statement of values, five-year loss runs and a financial summary. The account is clean, management is strong, and they have agreed to a $25,000 property deductible. They are looking for a response by Friday if possible.

Happy to jump on a call if anything is unclear.

Alicia Grant
Meridian Risk Partners
(214) 555-0142"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/26/2026",
        "producer_ref": "MRP-2026-1184",
        "legal_name": "Harbor Point Retail Group LLC",
        "dba": "Harbor Point Home & Apparel",
        "entity_type": "Limited Liability Company (Delaware)",
        "address": "4400 Preston Road, Suite 300, Plano, TX 75093",
        "years_in_business": "14 years (founded 2012)",
        "naics": "452000 — General merchandise and apparel retail",
        "website": "www.harborpointretail.example",
        "operations": "Retail sale of home goods and apparel through 8 leased and owned neighborhood stores in Texas (6) and Oklahoma (2). No fuel, no food service, no warehousing outside store back-rooms.",
        "revenue": 34000000, "payroll": 7800000, "employees": 210,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "03/01/2027",
        "stated_tiv": 18400000,
        "property_deductible": "$25,000 AWP (AOP)",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Continental Mutual Insurance Company",
        "prior_policy": "CPP-4419-22",
        "prior_expiration": "02/28/2027",
        "prior_premium": 61500,
        "reason_for_change": "Seeking competitive terms at natural renewal — no coverage or service issues.",
        "prior_actions": "None. Continuous coverage with Continental Mutual since 2018.",
        "remarks": [
            "Statement of values attached: 8 locations, total insured value $18,400,000 (building $12,150,000; contents $3,250,000; business income $3,000,000).",
            "Loss history attached: five-year loss run from Continental Mutual dated 12/18/2026 — one GL claim, closed.",
            "Financial summary attached (FY2025 revenue $34.0M).",
        ],
        "schedule_note": "Scheduled locations are listed in the attached Statement of Values (SOV 0141).",
    },
    "sov": {
        "insured": "Harbor Point Retail Group LLC",
        "valuation_date": "12/01/2026", "effective": "03/01/2027",
        "locations": [
            {"id": "L-01", "address": "4400 Preston Rd Ste 100", "city": "Plano", "state": "TX", "zip": "75093", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2004, "protection": "Sprinklered (wet), central station", "sqft": 18500, "building": 1900000, "contents": 560000, "bi": 500000, "notes": "Flagship store — owned"},
            {"id": "L-02", "address": "6100 W Park Blvd", "city": "Plano", "state": "TX", "zip": "75093", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2008, "protection": "Sprinklered (wet), central station", "sqft": 14200, "building": 1650000, "contents": 450000, "bi": 420000, "notes": "Owned"},
            {"id": "L-03", "address": "2501 Cedar Springs Rd", "city": "Dallas", "state": "TX", "zip": "75201", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2012, "protection": "Sprinklered (wet), central station", "sqft": 12800, "building": 1600000, "contents": 430000, "bi": 400000, "notes": "Leased — tenant improvements"},
            {"id": "L-04", "address": "1800 S University Dr", "city": "Fort Worth", "state": "TX", "zip": "76107", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2006, "protection": "Sprinklered (wet), central station", "sqft": 13100, "building": 1550000, "contents": 420000, "bi": 390000, "notes": "Owned"},
            {"id": "L-05", "address": "9500 Research Forest Dr", "city": "The Woodlands", "state": "TX", "zip": "77382", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2014, "protection": "Sprinklered (wet), central station", "sqft": 12000, "building": 1480000, "contents": 390000, "bi": 360000, "notes": "Leased"},
            {"id": "L-06", "address": "7615 W FM 1604", "city": "San Antonio", "state": "TX", "zip": "78249", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2015, "protection": "Sprinklered (wet), central station", "sqft": 11500, "building": 1430000, "contents": 380000, "bi": 340000, "notes": "Leased"},
            {"id": "L-07", "address": "6801 N May Ave", "city": "Oklahoma City", "state": "OK", "zip": "73116", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2003, "protection": "Sprinklered (wet), central station", "sqft": 12600, "building": 1400000, "contents": 340000, "bi": 310000, "notes": "Owned"},
            {"id": "L-08", "address": "4107 S Memorial Dr", "city": "Tulsa", "state": "OK", "zip": "74145", "occupancy": "Retail — home goods & apparel", "construction": "Masonry non-combustible", "year_built": 2001, "protection": "Sprinklered (wet), central station", "sqft": 11900, "building": 1140000, "contents": 280000, "bi": 280000, "notes": "Leased"},
        ],
        "footer": "Total insured value $18,400,000. No location in a designated coastal wind zone. Values per broker-provided appraisal dated 11/2026.",
    },
    "loss": {
        "title": "Harbor Point Retail Group LLC — 5-Year Loss Run",
        "insured": "Harbor Point Retail Group LLC",
        "carrier": "Continental Mutual Insurance Company",
        "policy": "CPP-4419-22 (Property & General Liability)",
        "period": "03/01/2021 – 02/28/2027",
        "as_of": "12/18/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [
            {"id": "CM-8821401", "date": "09/14/2023", "line": "GL", "description": "Slip and fall — Plano store", "status": "Closed", "paid": 12400, "reserved": 0},
        ],
        "remark": "One claim reported in the five-year period; closed. No property claims. Claim status verified as of 12/18/2026."
    },
    "financials": {
        "title": "Harbor Point Retail Group LLC — FY2025 Financial Summary",
        "insured": "Harbor Point Retail Group LLC", "fy_end": "12/31/2025",
        "years": [
            {"year": "FY2023", "revenue": 30800000, "ebitda": 3250000, "net_worth": 8900000, "total_assets": 14600000, "cash": 1250000},
            {"year": "FY2024", "revenue": 32400000, "ebitda": 3580000, "net_worth": 10100000, "total_assets": 15900000, "cash": 1480000},
            {"year": "FY2025", "revenue": 34000000, "ebitda": 3900000, "net_worth": 11200000, "total_assets": 17100000, "cash": 1620000},
        ],
        "notes": ["Revenue is net of returns. Company operates 8 stores with no franchise or wholesale channel.",
                  "No material litigation, tax liens or judgments disclosed by management."]
    },
})

# 2 ── Eastgate Family Restaurants LLC — refer: liquor + GL frequency
SPEC.append({
    "ref": "TS-26-0142",
    "key": "eastgate",
    "received_offset_min": 3 * 24 * 60 + 180,
    "broker": {"agency": "Great Lakes Brokerage", "contactName": "Simone Laurent",
               "email": "slaurent@greatlakesbrk.example", "phone": "(312) 555-0164"},
    "email": {
        "subject": "Eastgate Family Restaurants — Property / GL / Liquor — eff. 03/15/2027",
        "body": """Simone —

New package attached for Eastgate Family Restaurants, five full-service casual restaurants around Columbus. They run a tight operation, all five kitchens have hood suppression, and they carry liquor at all locations.

Please note the prior carrier is exiting the Ohio restaurant segment — the non-renewal is not experience-driven. Loss runs show two slip-and-fall claims in the last two years, both closed. They want a quote effective 3/15/2027.

Simone Laurent
Great Lakes Brokerage"""
    },
    "app": {
        "form_title": "Commercial Property, General Liability & Liquor — New Business Application",
        "prepared_date": "12/27/2026",
        "producer_ref": "GLB-2026-0771",
        "legal_name": "Eastgate Family Restaurants LLC",
        "dba": "Eastgate Kitchen & Bar",
        "entity_type": "Limited Liability Company (Ohio)",
        "address": "845 E Main Street, Columbus, OH 43205",
        "years_in_business": "17 years (founded 2009)",
        "naics": "722511 — Full-service restaurants",
        "website": "www.eastgatekitchen.example",
        "operations": "Operation of five full-service casual restaurants with full bar service (beer, wine, spirits) in Columbus, Dublin, Westerville, Hilliard and Gahanna, Ohio. Kitchen hood suppression systems inspected at all locations. No nightclub or entertainment operation.",
        "revenue": 12600000, "payroll": 4100000, "employees": 285,
        "lines": "Commercial Property; Commercial General Liability; Liquor Liability",
        "effective_date": "03/15/2027",
        "stated_tiv": 9200000,
        "property_deductible": "$10,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$0 (no deductible)",
        "liquor": "$1,000,000 each common cause / $1,000,000 aggregate",
        "prior_carrier": "Buckeye Specialty Insurance",
        "prior_policy": "BSP-2209981",
        "prior_expiration": "03/14/2027",
        "prior_premium": 84000,
        "reason_for_change": "Prior carrier is exiting the Ohio restaurant segment. Non-renewal is not experience-driven.",
        "prior_actions": "Non-renewed solely due to carrier market withdrawal (carrier exiting restaurant class in Ohio). No cancellation for cause.",
        "remarks": [
            "Statement of values attached: 5 restaurant locations, total insured value $9,200,000.",
            "Loss history attached: five-year loss run from Buckeye Specialty dated 12/15/2026 — two GL claims (both closed), one property claim (water damage, closed).",
            "Liquor liability requested at $1M/$1M. Liquor service is incidental to food service (approximately 22% of receipts).",
        ],
        "schedule_note": "Location values and protection details are in the attached Statement of Values (SOV 0142).",
    },
    "sov": {
        "insured": "Eastgate Family Restaurants LLC",
        "valuation_date": "12/01/2026", "effective": "03/15/2027",
        "locations": [
            {"id": "L-01", "address": "845 E Main St", "city": "Columbus", "state": "OH", "zip": "43205", "occupancy": "Restaurant — full service with bar", "construction": "Masonry", "year_built": 1998, "protection": "Sprinklered, hood suppression (Ansul), central station", "sqft": 4800, "building": 1120000, "contents": 420000, "bi": 560000, "notes": "Flagship — owned"},
            {"id": "L-02", "address": "6185 Perimeter Dr", "city": "Dublin", "state": "OH", "zip": "43017", "occupancy": "Restaurant — full service with bar", "construction": "Masonry", "year_built": 2006, "protection": "Sprinklered, hood suppression (Ansul), central station", "sqft": 4200, "building": 980000, "contents": 370000, "bi": 490000, "notes": "Leased"},
            {"id": "L-03", "address": "770 Polaris Pkwy", "city": "Westerville", "state": "OH", "zip": "43082", "occupancy": "Restaurant — full service with bar", "construction": "Masonry", "year_built": 2011, "protection": "Sprinklered, hood suppression (Ansul), central station", "sqft": 4400, "building": 1010000, "contents": 380000, "bi": 510000, "notes": "Leased"},
            {"id": "L-04", "address": "3975 Trueman Blvd", "city": "Hilliard", "state": "OH", "zip": "43026", "occupancy": "Restaurant — full service with bar", "construction": "Masonry", "year_built": 2014, "protection": "Sprinklered, hood suppression (Ansul), central station", "sqft": 4100, "building": 890000, "contents": 360000, "bi": 470000, "notes": "Leased"},
            {"id": "L-05", "address": "5750 N Hamilton Rd", "city": "Gahanna", "state": "OH", "zip": "43230", "occupancy": "Restaurant — full service with bar", "construction": "Masonry", "year_built": 2016, "protection": "Sprinklered, hood suppression (Ansul), central station", "sqft": 4000, "building": 800000, "contents": 370000, "bi": 470000, "notes": "Leased"},
        ],
        "footer": "Total insured value $9,200,000. Hood suppression certificates on file for all five locations (inspected 10/2026). No coastal wind exposure.",
    },
    "loss": {
        "title": "Eastgate Family Restaurants LLC — 5-Year Loss Run",
        "insured": "Eastgate Family Restaurants LLC",
        "carrier": "Buckeye Specialty Insurance",
        "policy": "BSP-2209981 (Property, GL & Liquor)",
        "period": "03/15/2022 – 03/14/2027",
        "as_of": "12/15/2026",
        "lines": "Commercial Property; Commercial General Liability; Liquor Liability",
        "claims": [
            {"id": "BS-4471022", "date": "04/22/2024", "line": "GL", "description": "Slip and fall — Dublin dining room", "status": "Closed", "paid": 38500, "reserved": 0},
            {"id": "BS-4501887", "date": "11/08/2024", "line": "GL", "description": "Slip and fall — Westerville entry", "status": "Closed", "paid": 22000, "reserved": 0},
            {"id": "BS-4390114", "date": "06/17/2023", "line": "Property", "description": "Water damage — supply line", "status": "Closed", "paid": 18000, "reserved": 0},
        ],
        "remark": "Two GL claims in 36 months, both closed. Liquor liability: no claims reported in the five-year period."
    },
    "financials": None,
})

# 3 ── Sierra Pacific Roofing Inc. — decline (out of appetite + GL frequency)
SPEC.append({
    "ref": "TS-26-0143",
    "key": "sierra",
    "received_offset_min": 1 * 24 * 60 + 120,
    "broker": {"agency": "Pacific Crest Underwriters", "contactName": "Ryan Tom",
               "email": "rtom@pacificcrest.example", "phone": "(916) 555-0133"},
    "email": {
        "subject": "Sierra Pacific Roofing Inc. — Property & GL — effective 02/01/2027",
        "body": """Ryan —

Attached is the renewal package for Sierra Pacific Roofing, a commercial roofing contractor here in Sacramento. They do flat and low-slope commercial work only — no residential. Revenue is $8.4M this year.

They are currently with Golden State Casualty and are shopping the program at renewal. Loss runs are attached; there have been a few workmanship-related GL claims. Let me know if Tarnfield can look at this class.

Ryan Tom
Pacific Crest Underwriters"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/28/2026",
        "producer_ref": "PCU-2026-0932",
        "legal_name": "Sierra Pacific Roofing Inc.",
        "dba": "",
        "entity_type": "Corporation (California)",
        "address": "3120 Raley Boulevard, Sacramento, CA 95838",
        "years_in_business": "15 years (founded 2011)",
        "naics": "238160 — Roofing contractors",
        "website": "www.sierrapacificroofing.example",
        "operations": "Commercial roofing contractor performing installation, replacement and repair of flat and low-slope roofing systems on commercial and industrial buildings. No residential work. Subcontracted labor approximately 30% of payroll. Crane work subcontracted.",
        "revenue": 8400000, "payroll": 5200000, "employees": 64,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "02/01/2027",
        "stated_tiv": 1900000,
        "property_deductible": "$10,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$0 (no deductible)",
        "prior_carrier": "Golden State Casualty",
        "prior_policy": "GSC-8891422",
        "prior_expiration": "01/31/2027",
        "prior_premium": 118000,
        "reason_for_change": "Shopping the market at renewal.",
        "prior_actions": "None.",
        "remarks": [
            "Statement of values attached: 2 locations (office/yard and equipment storage), total insured value $1,900,000.",
            "Loss history attached: five-year loss run from Golden State Casualty dated 12/19/2026.",
            "Completed operations and workmanship exposure is a standard part of this contractor's GL program.",
        ],
        "schedule_note": "Location values are in the attached Statement of Values (SOV 0143).",
    },
    "sov": {
        "insured": "Sierra Pacific Roofing Inc.",
        "valuation_date": "12/10/2026", "effective": "02/01/2027",
        "locations": [
            {"id": "L-01", "address": "3120 Raley Blvd", "city": "Sacramento", "state": "CA", "zip": "95838", "occupancy": "Contractor office & warehouse", "construction": "Masonry", "year_built": 1995, "protection": "Smoke detection, burglar alarm", "sqft": 9500, "building": 1120000, "contents": 320000, "bi": 120000, "notes": "Owned"},
            {"id": "L-02", "address": "4045 Metro Dr", "city": "Sacramento", "state": "CA", "zip": "95838", "occupancy": "Equipment storage yard", "construction": "Masonry", "year_built": 1999, "protection": "Fenced yard, camera", "sqft": 4200, "building": 240000, "contents": 100000, "bi": 0, "notes": "Owned — crane and roofing equipment"},
        ],
        "footer": "Total insured value $1,900,000. No coastal wind exposure. Contractor's equipment included in contents values."
    },
    "loss": {
        "title": "Sierra Pacific Roofing Inc. — 5-Year Loss Run",
        "insured": "Sierra Pacific Roofing Inc.",
        "carrier": "Golden State Casualty",
        "policy": "GSC-8891422 (Property & General Liability)",
        "period": "02/01/2022 – 01/31/2027",
        "as_of": "12/19/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [
            {"id": "GS-2210445", "date": "03/12/2024", "line": "GL", "description": "Water intrusion — roofing membrane", "status": "Closed", "paid": 64000, "reserved": 0},
            {"id": "GS-2230119", "date": "09/03/2024", "line": "GL", "description": "Property damage at job site", "status": "Closed", "paid": 18500, "reserved": 0},
            {"id": "GS-2290876", "date": "06/21/2025", "line": "GL", "description": "Falling debris — vehicle damage", "status": "Closed", "paid": 41000, "reserved": 0},
            {"id": "GS-2310442", "date": "02/14/2026", "line": "GL", "description": "Water intrusion — faulty membrane", "status": "Closed", "paid": 28000, "reserved": 0},
        ],
        "remark": "Four GL claims in 36 months, total paid $151,500. No property claims reported."
    },
    "financials": None,
})

# 4 ── Bayside Terrace Apartments LP — refer: coastal wind + frame + property losses
SPEC.append({
    "ref": "TS-26-0144",
    "key": "bayside",
    "received_offset_min": 1 * 24 * 60 + 60,
    "broker": {"agency": "Coastal Commercial Brokers", "contactName": "Marcus Bell",
               "email": "mbell@coastalbrokers.example", "phone": "(813) 555-0188"},
    "email": {
        "subject": "Bayside Terrace Apartments — Property & GL — Tampa — eff. 02/01/2027",
        "body": """Marcus —

Sending over the Bayside Terrace Apartments package, a 96-unit garden apartment community in Tampa (Hillsborough County). The asset is well maintained — roof replaced on two buildings after the 2025 storm season — but the property sits in Wind Zone 1 and the current carrier has pushed the wind deductible up.

They need a quote effective 2/1/2027. Five-year loss runs and FY2025 financials are attached. Please flag if a wind exclusion or higher wind deductible is needed.

Marcus Bell
Coastal Commercial Brokers"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/28/2026",
        "producer_ref": "CCB-2026-0450",
        "legal_name": "Bayside Terrace Apartments LP",
        "dba": "Bayside Terrace Apartments",
        "entity_type": "Limited Partnership (Florida)",
        "address": "1200 Bayshore Terrace Drive, Tampa, FL 33606",
        "years_in_business": "17 years (founded 2009)",
        "naics": "531110 — Lessors of residential buildings",
        "website": "www.baysideterracetampa.example",
        "operations": "Ownership and management of a 96-unit garden-style apartment community (four 3-story residential buildings plus leasing office) in Tampa, Florida. Wood-frame construction, built 2009. Occupancy is stabilized at 94%.",
        "revenue": 2050000, "payroll": 340000, "employees": 14,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "02/01/2027",
        "stated_tiv": 14800000,
        "property_deductible": "$25,000 AWP; 2% wind/hail",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Sunshine Property & Casualty",
        "prior_policy": "SPC-7742119",
        "prior_expiration": "01/31/2027",
        "prior_premium": 142000,
        "reason_for_change": "Shopping at renewal — current carrier increased wind deductible to 5%.",
        "prior_actions": "None.",
        "remarks": [
            "Statement of values attached: single location, total insured value $14,800,000 (building $11,200,000; contents $600,000; business income $3,000,000).",
            "Location is in coastal Wind Zone 1 (Hillsborough County, FL). Wood-frame construction.",
            "Loss history attached: five-year loss run from Sunshine Property & Casualty dated 12/16/2026 — two property claims.",
            "Financial summary attached (FY2025).",
        ],
        "schedule_note": "Wind zone designation is shown in the attached Statement of Values (SOV 0144).",
    },
    "sov": {
        "insured": "Bayside Terrace Apartments LP",
        "valuation_date": "12/05/2026", "effective": "02/01/2027",
        "locations": [
            {"id": "L-01", "address": "1200 Bayshore Terrace Dr", "city": "Tampa", "state": "FL", "zip": "33606", "occupancy": "Habitational — 96-unit garden apartments", "construction": "Wood frame (4 buildings, 3 stories)", "year_built": 2009, "protection": "Central station alarm, sprinklered common areas", "sqft": 98400, "building": 11200000, "contents": 600000, "bi": 3000000, "notes": "Coastal Wind Zone 1 — Hillsborough County, FL. Roofs B and C replaced 2025."},
        ],
        "footer": "Total insured value $14,800,000. Single location in coastal Wind Zone 1; wood-frame construction; wind/hail deductible 2% of TIV."
    },
    "loss": {
        "title": "Bayside Terrace Apartments LP — 5-Year Loss Run",
        "insured": "Bayside Terrace Apartments LP",
        "carrier": "Sunshine Property & Casualty",
        "policy": "SPC-7742119 (Commercial Property & GL)",
        "period": "02/01/2022 – 01/31/2027",
        "as_of": "12/16/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [
            {"id": "SP-1182044", "date": "10/11/2023", "line": "Property", "description": "Wind-driven roof and water damage", "status": "Closed", "paid": 32000, "reserved": 0},
            {"id": "SP-1219987", "date": "08/19/2025", "line": "Property", "description": "Tropical storm — roof, Bldg C", "status": "Closed", "paid": 28500, "reserved": 0},
            {"id": "SP-1197120", "date": "05/04/2024", "line": "GL", "description": "Slip and fall — parking lot", "status": "Closed", "paid": 15000, "reserved": 0},
        ],
        "remark": "Two property claims over $25,000 in 60 months, both closed. One GL claim, closed. No open reserves."
    },
    "financials": {
        "title": "Bayside Terrace Apartments LP — FY2025 Financial Summary",
        "insured": "Bayside Terrace Apartments LP", "fy_end": "12/31/2025",
        "years": [
            {"year": "FY2023", "revenue": 1820000, "ebitda": 1020000, "net_worth": 4100000, "total_assets": 12900000, "cash": 520000},
            {"year": "FY2024", "revenue": 1940000, "ebitda": 1110000, "net_worth": 4420000, "total_assets": 13400000, "cash": 610000},
            {"year": "FY2025", "revenue": 2050000, "ebitda": 1190000, "net_worth": 4800000, "total_assets": 14100000, "cash": 700000},
        ],
        "notes": ["Debt service coverage ratio reported by sponsor at 1.42x for FY2025.",
                  "Physical occupancy 94%; no rent concessions beyond standard leasing."]
    },
})

# 5 ── Cedar & Stone Cabinetry LLC — needs info: loss runs missing, incomplete value
SPEC.append({
    "ref": "TS-26-0145",
    "key": "cedar",
    "received_offset_min": 5 * 60,
    "broker": {"agency": "Northwest Commercial Brokers", "contactName": "Erin Walsh",
               "email": "ewalsh@northwestcb.example", "phone": "(503) 555-0127"},
    "email": {
        "subject": "Cedar & Stone Cabinetry — Property & GL — effective 01/15/2027",
        "body": """Erin —

New submission for Cedar & Stone Cabinetry in Portland. They manufacture custom cabinets and do installation work around Oregon and southwest Washington. Application, statement of values and the ACORD sections are attached.

The carrier's loss-run portal is down this morning — I will send the five-year loss runs as soon as it is back up, hopefully tomorrow. Please get started with what is here; they need coverage bound by 1/15/2027. Let me know if anything else is missing.

Erin Walsh
Northwest Commercial Brokers"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/29/2026",
        "producer_ref": "NWC-2026-0319",
        "legal_name": "Cedar & Stone Cabinetry LLC",
        "dba": "Cedar & Stone",
        "entity_type": "Limited Liability Company (Oregon)",
        "address": "5540 NE Columbia Boulevard, Portland, OR 97218",
        "years_in_business": "10 years (founded 2016)",
        "naics": "337110 — Wood kitchen cabinet and countertop manufacturing",
        "website": "www.cedarandstone.example",
        "operations": "Custom cabinet and millwork fabrication in a 14,000 sq ft shop (woodworking machinery, spray finishing booth) plus installation at customer sites by company crews. No mass-production assembly line; average 8-10 installations per week.",
        "revenue": 6800000, "payroll": 2900000, "employees": 47,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "01/15/2027",
        "stated_tiv": 4200000,
        "property_deductible": "$10,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Oregon Mutual Business Insurance",
        "prior_policy": "OMB-3301922",
        "prior_expiration": "01/14/2027",
        "prior_premium": 39500,
        "reason_for_change": "Natural renewal — seeking continued terms through broker.",
        "prior_actions": "None.",
        "remarks": [
            "Statement of values attached: 2 locations (fabrication shop and showroom/warehouse), stated total insured value $4,200,000.",
            "Loss history: five-year loss runs to follow separately from prior carrier (portal outage).",
            "Spray finishing booth is enclosed with suppression; wood dust collection system serviced quarterly.",
        ],
        "schedule_note": "See attached Statement of Values (SOV 0145).",
    },
    "sov": {
        "insured": "Cedar & Stone Cabinetry LLC",
        "valuation_date": "12/15/2026", "effective": "01/15/2027",
        "locations": [
            {"id": "L-01", "address": "5540 NE Columbia Blvd", "city": "Portland", "state": "OR", "zip": "97218", "occupancy": "Cabinet fabrication shop — woodworking", "construction": "Masonry", "year_built": 1978, "protection": "Wet sprinkler, dust collector, central station", "sqft": 14000, "building": 1450000, "contents": 950000, "bi": 600000, "notes": "Spray booth with suppression; dust collection serviced quarterly"},
            {"id": "L-02", "address": "8815 SE Stark St", "city": "Portland", "state": "OR", "zip": "97216", "occupancy": "Showroom & warehouse", "construction": "Masonry", "year_built": 1985, "protection": "Smoke detection, burglar alarm", "sqft": 6200, "building": 780000, "contents": None, "bi": 420000, "notes": "Contents value not yet provided by insured"},
        ],
        "footer": "Total insured value as submitted $4,200,000 (schedule total will increase once Location 2 contents value is provided). No coastal wind exposure."
    },
    "loss": None,
    "financials": None,
})

# 6 ── Northgate Medical Plaza LLC — refer: authority only (TIV > $20M)
SPEC.append({
    "ref": "TS-26-0146",
    "key": "northgate",
    "received_offset_min": 2 * 24 * 60 + 60,
    "broker": {"agency": "Heartland Insurance Group", "contactName": "Denise Kowalski",
               "email": "dkowalski@heartlandig.example", "phone": "(614) 555-0119"},
    "email": {
        "subject": "Northgate Medical Plaza LLC — Property & GL — effective 02/01/2027",
        "body": """Denise —

Attached is a clean medical office building risk for your review: Northgate Medical Plaza, three buildings in the Columbus suburbs, 148,000 sq ft total, multi-tenant outpatient clinics and imaging, no surgery. Masonry construction, built 2004–2016.

No losses in five years, strong sponsorship, and the current carrier is not competitive at renewal. Values and financials are attached. Effective 2/1/2027.

Denise Kowalski
Heartland Insurance Group"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/27/2026",
        "producer_ref": "HIG-2026-0620",
        "legal_name": "Northgate Medical Plaza LLC",
        "dba": "",
        "entity_type": "Limited Liability Company (Ohio)",
        "address": "2500 Northgate Center Drive, Columbus, OH 43231",
        "years_in_business": "22 years (founded 2004)",
        "naics": "531120 — Lessors of nonresidential buildings",
        "website": "www.northgatemedicalplaza.example",
        "operations": "Ownership and management of three multi-tenant medical office buildings (148,000 sq ft total, 3 stories or less, masonry construction) in the Columbus, Ohio suburbs. Tenants are outpatient clinics, diagnostic imaging and laboratory users. No surgery suites, no inpatient care.",
        "revenue": 4600000, "payroll": 610000, "employees": 22,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "02/01/2027",
        "stated_tiv": 23900000,
        "property_deductible": "$25,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Midwest Assurance Company",
        "prior_policy": "MAC-6612841",
        "prior_expiration": "01/31/2027",
        "prior_premium": 71000,
        "reason_for_change": "Current carrier premium increased 19% at renewal; seeking competitive terms.",
        "prior_actions": "None.",
        "remarks": [
            "Statement of values attached: 3 locations, total insured value $23,900,000 (building $19,600,000; contents $1,300,000; business income $3,000,000).",
            "Loss history attached: five-year loss run from Midwest Assurance dated 12/18/2026 — no losses reported.",
            "Financial summary attached (FY2025). No surgery, no inpatient exposure. Tenants carry their own professional liability.",
        ],
        "schedule_note": "See attached Statement of Values (SOV 0146).",
    },
    "sov": {
        "insured": "Northgate Medical Plaza LLC",
        "valuation_date": "12/01/2026", "effective": "02/01/2027",
        "locations": [
            {"id": "L-01", "address": "2500 Northgate Center Dr", "city": "Columbus", "state": "OH", "zip": "43231", "occupancy": "Medical office building — multi-tenant", "construction": "Masonry", "year_built": 2004, "protection": "Sprinklered (wet), central station", "sqft": 58000, "building": 7800000, "contents": 520000, "bi": 1200000, "notes": "Outpatient clinics and imaging"},
            {"id": "L-02", "address": "6200 Perimeter Lakes Dr", "city": "Dublin", "state": "OH", "zip": "43017", "occupancy": "Medical office building — multi-tenant", "construction": "Masonry", "year_built": 2008, "protection": "Sprinklered (wet), central station", "sqft": 52000, "building": 6900000, "contents": 460000, "bi": 1080000, "notes": "Outpatient clinics and laboratory"},
            {"id": "L-03", "address": "9100 Orion Place", "city": "Westerville", "state": "OH", "zip": "43082", "occupancy": "Medical office building — multi-tenant", "construction": "Masonry", "year_built": 2016, "protection": "Sprinklered (wet), central station", "sqft": 38000, "building": 4900000, "contents": 320000, "bi": 720000, "notes": "Outpatient clinics"},
        ],
        "footer": "Total insured value $23,900,000. No coastal wind exposure. Buildings 3 stories or less, masonry."
    },
    "loss": {
        "title": "Northgate Medical Plaza LLC — 5-Year Loss Run",
        "insured": "Northgate Medical Plaza LLC",
        "carrier": "Midwest Assurance Company",
        "policy": "MAC-6612841 (Property & General Liability)",
        "period": "02/01/2022 – 01/31/2027",
        "as_of": "12/18/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [],
        "remark": "No losses or claims reported for the insured or its locations in the requested five-year period."
    },
    "financials": {
        "title": "Northgate Medical Plaza LLC — FY2025 Financial Summary",
        "insured": "Northgate Medical Plaza LLC", "fy_end": "12/31/2025",
        "years": [
            {"year": "FY2023", "revenue": 4180000, "ebitda": 2610000, "net_worth": 10600000, "total_assets": 24800000, "cash": 1100000},
            {"year": "FY2024", "revenue": 4410000, "ebitda": 2760000, "net_worth": 11500000, "total_assets": 25100000, "cash": 1280000},
            {"year": "FY2025", "revenue": 4600000, "ebitda": 2900000, "net_worth": 12400000, "total_assets": 25400000, "cash": 1410000},
        ],
        "notes": ["Occupancy 97% across the three buildings; weighted average lease term 4.8 years.",
                  "No mortgage default, litigation or environmental matters disclosed."]
    },
})

# 7 ── Vantage Logistics Warehouses LLC — needs info: TIV conflict between application and schedule
SPEC.append({
    "ref": "TS-26-0147",
    "key": "vantage",
    "received_offset_min": 1 * 24 * 60 + 240,
    "broker": {"agency": "Basin Commercial Insurance", "contactName": "Hannah Ito",
               "email": "hito@basincommercial.example", "phone": "(775) 555-0121"},
    "email": {
        "subject": "Vantage Logistics Warehouses — Property & GL — effective 02/01/2027",
        "body": """Hannah —

Attached is the Vantage Logistics Warehouses package — four warehouse/distribution buildings in Reno and California (Stockton and Fresno). They are a clean landlord risk with good tenants; one tenant does third-party logistics and uses racked storage for standard commodities (no hazmat).

Application, statement of values, loss runs and financials are attached. Effective date requested is 2/1/2027. Please confirm receipt and let me know if you need anything else.

Hannah Ito
Basin Commercial Insurance"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/28/2026",
        "producer_ref": "BCI-2026-0865",
        "legal_name": "Vantage Logistics Warehouses LLC",
        "dba": "Vantage Logistics Parks",
        "entity_type": "Limited Liability Company (Nevada)",
        "address": "9500 Double R Boulevard, Reno, NV 89521",
        "years_in_business": "11 years (founded 2015)",
        "naics": "493110 — General warehousing and storage",
        "website": "www.vantagelogisticsparks.example",
        "operations": "Ownership and leasing of four warehouse and distribution buildings (Reno NV — 2; Stockton CA — 1; Fresno CA — 1) totaling 412,000 sq ft. One tenant operates a third-party logistics operation using racked storage of standard consumer commodities; no hazardous materials, no cold storage, no ammonia.",
        "revenue": 6200000, "payroll": 720000, "employees": 31,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "02/01/2027",
        "stated_tiv": 18400000,
        "property_deductible": "$50,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Sierra Mutual Insurance",
        "prior_policy": "SMI-5521088",
        "prior_expiration": "01/31/2027",
        "prior_premium": 96000,
        "reason_for_change": "Existing carrier non-renewing the California warehouse portfolio; seeking admitted market.",
        "prior_actions": "None.",
        "remarks": [
            "Statement of values attached: 4 locations.",
            "Total insured value stated on this application: $18,400,000.",
            "Loss history attached: five-year loss run from Sierra Mutual dated 12/14/2026.",
            "Financial summary attached (FY2025).",
        ],
        "schedule_note": "Location detail is provided in the attached Statement of Values (SOV 0147).",
    },
    "sov": {
        "insured": "Vantage Logistics Warehouses LLC",
        "valuation_date": "12/10/2026", "effective": "02/01/2027",
        "locations": [
            {"id": "L-01", "address": "9500 Double R Blvd", "city": "Reno", "state": "NV", "zip": "89521", "occupancy": "Warehouse — distribution", "construction": "Masonry non-combustible", "year_built": 2007, "protection": "Sprinklered (ESFR), central station", "sqft": 128000, "building": 5600000, "contents": 1000000, "bi": 2200000, "notes": "3PL tenant — racked storage, standard commodities"},
            {"id": "L-02", "address": "11300 Virginia St", "city": "Reno", "state": "NV", "zip": "89506", "occupancy": "Warehouse — distribution", "construction": "Masonry non-combustible", "year_built": 2010, "protection": "Sprinklered (ESFR), central station", "sqft": 104000, "building": 4800000, "contents": 800000, "bi": 2000000, "notes": "Multi-tenant — general storage"},
            {"id": "L-03", "address": "3400 Newcastle Rd", "city": "Stockton", "state": "CA", "zip": "95215", "occupancy": "Warehouse — distribution", "construction": "Masonry non-combustible", "year_built": 2004, "protection": "Sprinklered, central station", "sqft": 98000, "building": 2900000, "contents": 600000, "bi": 1400000, "notes": "Multi-tenant — general storage"},
            {"id": "L-04", "address": "2550 S East Ave", "city": "Fresno", "state": "CA", "zip": "93706", "occupancy": "Warehouse — distribution", "construction": "Masonry non-combustible", "year_built": 1998, "protection": "Sprinklered, central station", "sqft": 82000, "building": 1800000, "contents": 500000, "bi": 1000000, "notes": "Single tenant — general storage"},
        ],
        "footer": "Total insured value per schedule $24,600,000 (building $15,100,000; contents $2,900,000; BI $6,600,000). No coastal wind exposure."
    },
    "loss": {
        "title": "Vantage Logistics Warehouses LLC — 5-Year Loss Run",
        "insured": "Vantage Logistics Warehouses LLC",
        "carrier": "Sierra Mutual Insurance",
        "policy": "SMI-5521088 (Commercial Property & GL)",
        "period": "02/01/2022 – 01/31/2027",
        "as_of": "12/14/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [
            {"id": "SM-3301982", "date": "05/28/2024", "line": "Property", "description": "Wind/hail — roof damage, Reno", "status": "Closed", "paid": 45000, "reserved": 0},
            {"id": "SM-3284110", "date": "08/15/2023", "line": "GL", "description": "Forklift damage — tenant goods", "status": "Closed", "paid": 9800, "reserved": 0},
        ],
        "remark": "One property claim over $25,000 in 60 months, closed. One GL claim, closed."
    },
    "financials": {
        "title": "Vantage Logistics Warehouses LLC — FY2025 Financial Summary",
        "insured": "Vantage Logistics Warehouses LLC", "fy_end": "12/31/2025",
        "years": [
            {"year": "FY2023", "revenue": 5400000, "ebitda": 3300000, "net_worth": 6900000, "total_assets": 21900000, "cash": 880000},
            {"year": "FY2024", "revenue": 5800000, "ebitda": 3540000, "net_worth": 7500000, "total_assets": 22400000, "cash": 960000},
            {"year": "FY2025", "revenue": 6200000, "ebitda": 3810000, "net_worth": 8100000, "total_assets": 22900000, "cash": 1050000},
        ],
        "notes": ["Occupancy 91% across the portfolio; largest tenant 18% of rentable area.",
                  "No property-level appraisals updated since 2024; values per broker schedule."]
    },
})

# 8 ── Brookfield Event Center Inc. — refer (liquor + assembly) → quoted by Senior
SPEC.append({
    "ref": "TS-26-0148",
    "key": "brookfield",
    "received_offset_min": 4 * 24 * 60 + 300,
    "broker": {"agency": "Keystone Brokerage Partners", "contactName": "Paul Ziegler",
               "email": "pziegler@keystonebp.example", "phone": "(215) 555-0156"},
    "email": {
        "subject": "Brookfield Event Center — Property, GL & Liquor — effective 01/01/2027",
        "body": """Paul —

Sending the Brookfield Event Center package. It is a single banquet and event venue in King of Prussia with a posted capacity of 320 guests and a full liquor license. They host weddings, corporate events and trade association dinners.

Effective date is 1/1/2027 so timing is tight. Package includes the application, statement of values, five-year loss runs and covering note. Let me know if you need anything further.

Paul Ziegler
Keystone Brokerage Partners"""
    },
    "app": {
        "form_title": "Commercial Property, General Liability & Liquor — New Business Application",
        "prepared_date": "12/26/2026",
        "producer_ref": "KBP-2026-0448",
        "legal_name": "Brookfield Event Center Inc.",
        "dba": "Brookfield Ballroom",
        "entity_type": "Corporation (Pennsylvania)",
        "address": "1100 Horizon Drive, King of Prussia, PA 19406",
        "years_in_business": "13 years (founded 2013)",
        "naics": "722320 — Caterers and banquet halls",
        "website": "www.brookfieldeventcenter.example",
        "operations": "Operation of a single 14,000 sq ft banquet and event venue with posted assembly capacity of 320 guests. Full liquor license; in-house catering kitchen and bar service. Events are private ticketed or contracted functions (weddings, corporate, association dinners). No nightclub or standing-room entertainment. Security staffed for events above 250 guests.",
        "revenue": 3900000, "payroll": 1100000, "employees": 46,
        "lines": "Commercial Property; Commercial General Liability; Liquor Liability",
        "effective_date": "01/01/2027",
        "stated_tiv": 5600000,
        "property_deductible": "$10,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$0 (no deductible)",
        "liquor": "$1,000,000 each common cause / $1,000,000 aggregate",
        "prior_carrier": "Penn Specialty Insurance",
        "prior_policy": "PSI-2207715",
        "prior_expiration": "12/31/2026",
        "prior_premium": 47500,
        "reason_for_change": "Prior carrier exiting special events business; non-renewal not experience-driven.",
        "prior_actions": "Non-renewed due to carrier exit from special events segment.",
        "remarks": [
            "Statement of values attached: single venue, total insured value $5,600,000.",
            "Posted assembly capacity 320 guests; full liquor license; bar service provided by venue staff.",
            "Loss history attached: five-year loss run from Penn Specialty dated 12/15/2026 — one GL claim, one small property claim.",
        ],
        "schedule_note": "See attached Statement of Values (SOV 0148).",
    },
    "sov": {
        "insured": "Brookfield Event Center Inc.",
        "valuation_date": "12/01/2026", "effective": "01/01/2027",
        "locations": [
            {"id": "L-01", "address": "1100 Horizon Dr", "city": "King of Prussia", "state": "PA", "zip": "19406", "occupancy": "Banquet hall / event venue — capacity 320", "construction": "Masonry", "year_built": 2002, "protection": "Sprinklered (wet), central station; hood suppression", "sqft": 14000, "building": 3900000, "contents": 900000, "bi": 800000, "notes": "Full liquor license; posted assembly capacity 320; security staffed above 250 guests"},
        ],
        "footer": "Total insured value $5,600,000. No coastal wind exposure. Liquor liability requested $1M/$1M."
    },
    "loss": {
        "title": "Brookfield Event Center Inc. — 5-Year Loss Run",
        "insured": "Brookfield Event Center Inc.",
        "carrier": "Penn Specialty Insurance",
        "policy": "PSI-2207715 (Property, GL & Liquor)",
        "period": "01/01/2022 – 12/31/2026",
        "as_of": "12/15/2026",
        "lines": "Commercial Property; Commercial General Liability; Liquor Liability",
        "claims": [
            {"id": "PS-7712043", "date": "05/18/2024", "line": "GL", "description": "Slip and fall — event guest", "status": "Closed", "paid": 45000, "reserved": 0},
            {"id": "PS-7601129", "date": "09/09/2023", "line": "Property", "description": "Kitchen water damage", "status": "Closed", "paid": 12000, "reserved": 0},
        ],
        "remark": "One GL claim in 36 months ($45,000 closed). One property claim below $25,000. Liquor: no claims reported."
    },
    "financials": None,
})

# 9 ── Copperline Brewing Co. — agent decline, Senior override quote
SPEC.append({
    "ref": "TS-26-0149",
    "key": "copperline",
    "received_offset_min": 5 * 24 * 60 + 120,
    "broker": {"agency": "Piedmont Risk Group", "contactName": "Tara Nguyen",
               "email": "tnguyen@piedmontrisk.example", "phone": "(704) 555-0190"},
    "email": {
        "subject": "Copperline Brewing Co. — Property & GL — effective 01/15/2027",
        "body": """Tara —

Attached is the Copperline Brewing package. They are a small craft brewery and taproom in Asheville — 15-barrel brewhouse, no canning line, no distribution beyond self-hauled kegs to a handful of local restaurants. In operation since June 2025, so no long loss history.

Two standard carriers have already declined them on class. Property and GL requested effective 1/15/2027. The application, statement of values, loss runs (since inception) and covering note are attached.

Tara Nguyen
Piedmont Risk Group"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/24/2026",
        "producer_ref": "PRG-2026-0522",
        "legal_name": "Copperline Brewing Co. LLC",
        "dba": "Copperline Brewing",
        "entity_type": "Limited Liability Company (North Carolina)",
        "address": "78 River Arts Place, Asheville, NC 28801",
        "years_in_business": "1.5 years (in operation since June 2025)",
        "naics": "312120 — Breweries",
        "website": "www.copperlinebrewing.example",
        "operations": "Craft brewery with 15-barrel brewhouse and on-premises taproom serving beer and light food. No canning or bottling line. Self-hauled keg distribution to local restaurants (less than 10% of revenue). Taproom seats 64; no entertainment beyond acoustic music.",
        "revenue": 2400000, "payroll": 860000, "employees": 24,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "01/15/2027",
        "stated_tiv": 3100000,
        "property_deductible": "$10,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$2,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Prior coverage: none (new venture). Declined by two standard carriers on class.",
        "prior_policy": "N/A",
        "prior_expiration": "N/A",
        "prior_premium": 0,
        "reason_for_change": "First standalone program since start-up; two carriers declined on brewing class.",
        "prior_actions": "Declined by two standard markets due to brewing occupancy (class-based, no loss experience).",
        "remarks": [
            "Statement of values attached: single location, total insured value $3,100,000.",
            "Loss history since inception attached: one equipment loss (glycol leak), closed.",
            "On-premises taproom serves alcohol; liquor liability not requested. Brewhouse: 15 bbl; no canning line; no packaged distribution.",
        ],
        "schedule_note": "See attached Statement of Values (SOV 0149).",
    },
    "sov": {
        "insured": "Copperline Brewing Co. LLC",
        "valuation_date": "12/01/2026", "effective": "01/15/2027",
        "locations": [
            {"id": "L-01", "address": "78 River Arts Pl", "city": "Asheville", "state": "NC", "zip": "28801", "occupancy": "Brewery & taproom — 15 bbl brewhouse", "construction": "Masonry", "year_built": 1968, "protection": "Sprinklered, central station", "sqft": 8600, "building": 1650000, "contents": 950000, "bi": 500000, "notes": "Leased building; tenant improvements and brewery equipment included. Renovated 2025."},
        ],
        "footer": "Total insured value $3,100,000. No coastal wind exposure. Taproom liquor service — liquor liability not requested."
    },
    "loss": {
        "title": "Copperline Brewing Co. LLC — Loss Run (Since Inception)",
        "insured": "Copperline Brewing Co. LLC",
        "carrier": "Prior carrier: none — new venture (loss history provided by broker from property manager)",
        "policy": "N/A — inception 06/2025",
        "period": "06/2025 – 12/2026",
        "as_of": "12/10/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [
            {"id": "CL-2025-01", "date": "10/08/2025", "line": "Property", "description": "Glycol leak — equipment damage", "status": "Closed", "paid": 16000, "reserved": 0},
        ],
        "remark": "One property claim since inception, closed. No GL claims. No prior carrier loss runs — new venture in operation since June 2025."
    },
    "financials": None,
})

# 10 ── Brightwater Dental Group PLLC — fresh, live demo submission
SPEC.append({
    "ref": "TS-26-0150",
    "key": "brightwater",
    "received_offset_min": 25,
    "broker": {"agency": "Bluegrass Risk Advisors", "contactName": "Ethan Cole",
               "email": "ecole@bluegrassrisk.example", "phone": "(615) 555-0177"},
    "email": {
        "subject": "Brightwater Dental Group — Property & GL — effective 02/01/2027",
        "body": """Ethan —

New submission attached for Brightwater Dental Group, two dental clinics in Nashville and Franklin, Tennessee. General dentistry only — no oral surgery under general anesthesia. Both locations are leased and recently built out.

Clean five-year loss history (none), and the current carrier is non-renewing the program because they are leaving the dental class in Tennessee. They need a quote effective 2/1/2027. Application, statement of values and loss runs attached.

Ethan Cole
Bluegrass Risk Advisors"""
    },
    "app": {
        "form_title": "Commercial Property & General Liability — New Business Application",
        "prepared_date": "12/29/2026",
        "producer_ref": "BRA-2026-0903",
        "legal_name": "Brightwater Dental Group PLLC",
        "dba": "Brightwater Dental",
        "entity_type": "Professional Limited Liability Company (Tennessee)",
        "address": "2100 West End Avenue, Suite 400, Nashville, TN 37203",
        "years_in_business": "8 years (founded 2018)",
        "naics": "621210 — Offices of dentists",
        "website": "www.brightwaterdental.example",
        "operations": "Two general dentistry clinics (Nashville and Franklin, Tennessee) providing routine dental care, restorative dentistry and hygiene. No oral surgery under general anesthesia; no onsite laboratory. Both locations are leased with recent tenant build-outs.",
        "revenue": 5100000, "payroll": 2700000, "employees": 38,
        "lines": "Commercial Property; Commercial General Liability",
        "effective_date": "02/01/2027",
        "stated_tiv": 2400000,
        "property_deductible": "$5,000 AWP",
        "gl_occ": "$1,000,000 each occurrence",
        "gl_agg": "$3,000,000 general aggregate",
        "gl_prod": "$2,000,000 products / completed operations aggregate",
        "gl_deductible": "$2,500 each claim",
        "prior_carrier": "Volunteer State Dental Mutual",
        "prior_policy": "VSD-4410287",
        "prior_expiration": "01/31/2027",
        "prior_premium": 18900,
        "reason_for_change": "Prior carrier exiting the dental class in Tennessee — non-renewal not experience-driven.",
        "prior_actions": "Non-renewed due to carrier market withdrawal (dental class, Tennessee).",
        "remarks": [
            "Statement of values attached: 2 locations, total insured value $2,400,000.",
            "Loss history attached: five-year loss run from Volunteer State Dental Mutual dated 12/22/2026 — no losses reported.",
            "Business interruption included at $340,000; tenant improvements included in building values.",
        ],
        "schedule_note": "See attached Statement of Values (SOV 0150).",
    },
    "sov": {
        "insured": "Brightwater Dental Group PLLC",
        "valuation_date": "12/01/2026", "effective": "02/01/2027",
        "locations": [
            {"id": "L-01", "address": "2100 West End Ave Ste 400", "city": "Nashville", "state": "TN", "zip": "37203", "occupancy": "Dental clinic — general dentistry", "construction": "Masonry (leased suite, built out 2019)", "year_built": 2019, "protection": "Sprinklered (wet), central station", "sqft": 5200, "building": 720000, "contents": 460000, "bi": 200000, "notes": "Leased — tenant improvements; dental chairs and imaging equipment"},
            {"id": "L-02", "address": "1800 Carothers Pkwy Ste 210", "city": "Franklin", "state": "TN", "zip": "37067", "occupancy": "Dental clinic — general dentistry", "construction": "Masonry (leased suite, built out 2021)", "year_built": 2021, "protection": "Sprinklered (wet), central station", "sqft": 4600, "building": 520000, "contents": 360000, "bi": 140000, "notes": "Leased — tenant improvements; dental chairs and imaging equipment"},
        ],
        "footer": "Total insured value $2,400,000. No coastal wind exposure. No onsite laboratory; no general anesthesia surgery."
    },
    "loss": {
        "title": "Brightwater Dental Group PLLC — 5-Year Loss Run",
        "insured": "Brightwater Dental Group PLLC",
        "carrier": "Volunteer State Dental Mutual",
        "policy": "VSD-4410287 (Property & General Liability)",
        "period": "02/01/2022 – 01/31/2027",
        "as_of": "12/22/2026",
        "lines": "Commercial Property; Commercial General Liability",
        "claims": [],
        "remark": "No losses or claims reported in the past five (5) years."
    },
    "financials": None,
})


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    manifest = {"generated_for": "Tarnfield Commercial Insurance — fictional sample data", "submissions": []}
    for spec in SPEC:
        ref = spec["ref"]
        folder = os.path.join(SAMPLES, ref)
        os.makedirs(folder, exist_ok=True)
        docs = []

        # Application PDF
        app_file = f"ACORD 125 Application - {ref}.pdf"
        app_path = os.path.join(folder, app_file)
        make_application_pdf(app_path, spec, spec["app"])
        docs.append({"id": f"{ref}-app", "title": "ACORD 125 application", "filename": app_file, "docType": "application",
                     "mime": "application/pdf", "path": f"/samples/{ref}/{app_file}", "sha256": sha256_file(app_path)})

        # Statement of values XLSX
        if spec.get("sov"):
            sov_file = f"Statement of Values - {ref}.xlsx"
            sov_path = os.path.join(folder, sov_file)
            make_schedule_xlsx(sov_path, spec, spec["sov"])
            docs.append({"id": f"{ref}-sov", "title": "Statement of values", "filename": sov_file, "docType": "schedule",
                         "mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                         "path": f"/samples/{ref}/{sov_file}", "sha256": sha256_file(sov_path)})

        # Loss runs PDF
        if spec.get("loss"):
            loss_file = f"Loss Runs - {ref}.pdf"
            loss_path = os.path.join(folder, loss_file)
            make_loss_runs_pdf(loss_path, spec, spec["loss"])
            docs.append({"id": f"{ref}-loss", "title": "Loss runs (5 years)", "filename": loss_file, "docType": "loss_runs",
                         "mime": "application/pdf", "path": f"/samples/{ref}/{loss_file}", "sha256": sha256_file(loss_path)})

        # Financials PDF
        if spec.get("financials"):
            fin_file = f"Financial Summary - {ref}.pdf"
            fin_path = os.path.join(folder, fin_file)
            make_financials_pdf(fin_path, spec, spec["financials"])
            docs.append({"id": f"{ref}-fin", "title": "Financial summary", "filename": fin_file, "docType": "financials",
                         "mime": "application/pdf", "path": f"/samples/{ref}/{fin_file}", "sha256": sha256_file(fin_path)})

        # Covering note (broker email body) saved as a text file too
        note_file = f"Covering Note - {ref}.txt"
        note_path = os.path.join(folder, note_file)
        note_text = f"From: {spec['broker']['contactName']} <{spec['broker']['email']}>\nTo: Tarnfield New Business Intake <submissions@tarnfield.example>\nSubject: {spec['email']['subject']}\n\n{spec['email']['body']}\n"
        with open(note_path, "w") as f:
            f.write(note_text)
        docs.append({"id": f"{ref}-note", "title": "Broker covering note", "filename": note_file, "docType": "covering_note",
                     "mime": "text/plain", "path": f"/samples/{ref}/{note_file}", "sha256": sha256_file(note_path)})

        manifest["submissions"].append({
            "ref": ref, "key": spec["key"],
            "received_offset_min": spec["received_offset_min"],
            "broker": spec["broker"],
            "email": {"fromName": spec["broker"]["contactName"], "fromEmail": spec["broker"]["email"],
                      "to": "submissions@tarnfield.example", "subject": spec["email"]["subject"], "body": spec["email"]["body"]},
            "documents": docs,
        })
        print(f"generated {ref} ({len(docs)} docs)")

    with open(os.path.join(ROOT, "scripts", "sample-manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print("wrote scripts/sample-manifest.json")


if __name__ == "__main__":
    main()
