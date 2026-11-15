#!/usr/bin/env python3
"""Compare the imported job-family query with the source aggregation contract."""

import json
import os
import shutil
import subprocess
import unittest
from collections import Counter
from collections.abc import Callable
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
QUERY_NAME = "agg_job_family_structure"
NODE = shutil.which("node")
PGLITE_MODULE = os.environ.get("PGLITE_MODULE_PATH")


def load_query() -> str:
    config = yaml.safe_load((ROOT / "scripts/betty/dashboard_tables.yaml").read_text())
    entries = [entry for entry in config["tables"] if entry["name"] == QUERY_NAME]
    if len(entries) != 1:
        raise AssertionError(f"expected one {QUERY_NAME} entry, found {len(entries)}")
    entry = entries[0]
    if entry["key"] != ["country_code", "sector"]:
        raise AssertionError(f"unexpected key: {entry['key']}")
    return entry["query"]


def fixture_rows() -> tuple[list[dict], list[dict]]:
    people: list[dict] = []
    clusters: list[dict] = []

    def add(
        person_id: str,
        country_code: str | None,
        payload: dict | None = None,
        job_title: str | None = None,
        worker_type: str = "employee",
    ) -> None:
        people.append(
            {
                "person_id": person_id,
                "country_code": country_code,
                "worker_type": worker_type,
                "source_row_payload": payload or {},
                "job_title": job_title,
            }
        )

    for i in range(45):
        add(
            f"tie-{i:02}",
            "SG",
            {
                "Job Family Group": f"Group {i:02}",
                "Job Family": f"Family {i:02}",
                "Job Profile": f"Profile {i:02}",
            },
        )
    add(
        "tie-group-zero",
        "SG",
        {
            "Job Family Group": "Group 00",
            "Job Family": "Family 00",
            "Job Profile": "Profile 00",
        },
    )
    for i in range(5):
        add(
            f"other-{i}",
            "SG",
            {
                "Job Family Group": "Other Existing Group",
                "Job Family": "Other Existing Family",
                "Job Profile": "Other Existing Profile",
            },
        )
    add(
        "blank-fallback",
        "SG",
        {"Job Family Group": "  ", "Job Family": "", "Job Profile": "  "},
        "  Fallback title  ",
    )
    for i in range(5):
        add(
            f"null-fallback-{i}",
            "SG",
            {"Job Family Group": None, "Job Family": None, "Job Profile": None},
            " ",
        )
    add(
        "hps-person",
        "SG",
        {
            "Job Family Group": "Sector Group",
            "Job Family": "Sector Family",
            "Job Profile": "Sector Profile",
        },
    )
    add(
        "multi-sector-person",
        "SG",
        {
            "Job Family Group": "Multi Group",
            "Job Family": "Multi Family",
            "Job Profile": "Multi Profile",
        },
    )
    clusters.extend(
        [
            {"person_id": "hps-person", "leadership_cluster": "HMPS"},
            {"person_id": "hps-person", "leadership_cluster": "HMPS"},
            {"person_id": "multi-sector-person", "leadership_cluster": "HMPS"},
            {"person_id": "multi-sector-person", "leadership_cluster": "MNC"},
        ]
    )
    add(
        "my-mnc-person",
        "MY",
        {
            "Job Family Group": "MY Group",
            "Job Family": "MY Family",
            "Job Profile": "MY Profile",
        },
    )
    clusters.append({"person_id": "my-mnc-person", "leadership_cluster": "MNC"})
    add(
        "my-big-person",
        "MY",
        {
            "Job Family Group": "MY Big Group",
            "Job Family": "MY Big Family",
            "Job Profile": "MY Big Profile",
        },
    )
    clusters.append({"person_id": "my-big-person", "leadership_cluster": "BIG"})
    add(
        "my-whitespace-labels",
        "MY",
        {
            "Job Family Group": "\tTabbed Group\t",
            "Job Family": "\u00a0Wide Family\u00a0",
            "Job Profile": "\u2003Em Profile\u2003",
        },
    )
    for i in range(4):
        add(
            f"my-whitespace-labels-{i}",
            "MY",
            {
                "Job Family Group": "\tTabbed Group\t",
                "Job Family": "\u00a0Wide Family\u00a0",
                "Job Profile": "\u2003Em Profile\u2003",
            },
        )
    add(
        "not-employee",
        "SG",
        {"Job Family Group": "Excluded", "Job Family": "Excluded", "Job Profile": "Excluded"},
        worker_type="contractor",
    )
    clusters.append({"person_id": "not-employee", "leadership_cluster": "HMPS"})
    add(
        "no-country",
        None,
        {"Job Family Group": "No Country", "Job Family": "No Country", "Job Profile": "No Country"},
    )

    return people, clusters


def source_result(people: list[dict], clusters: list[dict]) -> list[dict]:
    memberships: dict[str, set[str]] = {}
    for cluster in clusters:
        memberships.setdefault(cluster["person_id"], set()).add(cluster["leadership_cluster"])

    sector_clusters = {"all": None, "hps": "HMPS", "mnc": "MNC", "big": "BIG"}
    countries = sorted(
        {p["country_code"] for p in people if p["worker_type"] == "employee"},
        key=lambda country: (country is not None, country or ""),
    )
    results = []
    for country in countries:
        for sector, workforce_key in sector_clusters.items():
            scoped = [
                p
                for p in people
                if p["country_code"] == country
                and p["worker_type"] == "employee"
                and (
                    workforce_key is None or workforce_key in memberships.get(p["person_id"], set())
                )
            ]

            def label(
                payload: dict, payload_key: str, fallback: str, job_title: str | None = None
            ) -> str:
                payload_value = payload.get(payload_key)
                value = str(payload_value).strip(" ") if payload_value is not None else ""
                if value:
                    return value
                if job_title is not None:
                    title = job_title.strip(" ")
                    if title:
                        return title
                return fallback

            values = []
            for scoped_person in scoped:
                payload = scoped_person["source_row_payload"]
                group = label(payload, "Job Family Group", "Unclassified Job Family Group")
                family = label(payload, "Job Family", "Unclassified Job Family")
                profile = label(
                    payload,
                    "Job Profile",
                    "Unclassified Job Profile",
                    scoped_person["job_title"],
                )
                values.append((group, family, profile))

            def top(values: list[tuple[str, str, str]], limit: int, index: int) -> set[str]:
                counts = Counter(value[index] for value in values)
                return {
                    label
                    for label, _ in sorted(counts.items(), key=lambda item: (-item[1], item[0]))[
                        :limit
                    ]
                }

            groups, families, profiles = top(values, 12, 0), top(values, 30, 1), top(values, 40, 2)
            buckets = Counter(
                (
                    group if group in groups else "Other Job Family Groups",
                    family if family in families else "Other Job Families",
                    profile if profile in profiles else "Other Job Profiles",
                )
                for group, family, profile in values
            )
            results.append({"country_code": country, "sector": sector, "buckets": dict(buckets)})
    return results


def published(row: dict) -> dict:
    """Mirror the source SQL: totals and Other counts sum the buckets of 5 or more.

    A category with no bucket at all is 0. A category whose buckets are all under 5 is None.
    """
    buckets = row["buckets"]
    visible = {bucket: count for bucket, count in buckets.items() if count >= 5}
    group_links: Counter = Counter()
    profile_links: Counter = Counter()
    for (group, family, profile), count in visible.items():
        group_links[(group, family)] += count
        profile_links[(family, profile)] += count

    def links(counts: Counter) -> list[dict]:
        return [
            {"source": source, "target": target, "count": count}
            for (source, target), count in counts.items()
        ]

    def category_total(in_category: Callable[[tuple[str, str, str]], bool]) -> int | None:
        if not any(in_category(bucket) for bucket in buckets):
            return 0
        shown = [count for bucket, count in visible.items() if in_category(bucket)]
        return sum(shown) if shown else None

    return {
        "country_code": row["country_code"],
        "sector": row["sector"],
        "group_to_family": links(group_links),
        "family_to_profile": links(profile_links),
        "total": category_total(lambda bucket: True),
        "other_group_count": category_total(lambda bucket: bucket[0].startswith("Other")),
        "other_family_count": category_total(lambda bucket: bucket[1].startswith("Other")),
        "other_profile_count": category_total(lambda bucket: bucket[2].startswith("Other")),
        "partial": any(count < 5 for count in buckets.values()),
    }


def run_query(query: str, people: list[dict], clusters: list[dict]) -> list[dict]:
    if not NODE or not PGLITE_MODULE or not Path(PGLITE_MODULE).is_file():
        raise unittest.SkipTest("Node and PGLite are required for executed PostgreSQL fixtures")
    script = r"""
      import { pathToFileURL } from 'node:url';
      import { readFileSync } from 'node:fs';
      const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
      const input = JSON.parse(readFileSync(0, 'utf8'));
      const db = new PGlite();
      await db.exec(`create schema betty_workforce;
        create table betty_workforce.people_current (
          person_id text, country_code text, worker_type text,
          source_row_payload jsonb, job_title text
        );
        create table betty_workforce.workforce_industry_clusters (
          person_id text, leadership_cluster text
        );`);
      const addPeople = async (rows) => {
        for (const p of rows) await db.query(
          `insert into betty_workforce.people_current values ($1, $2, $3, $4::jsonb, $5)`,
          [p.person_id, p.country_code, p.worker_type, JSON.stringify(p.source_row_payload), p.job_title]
        );
      };
      await addPeople(input.people);
      for (const c of input.clusters) await db.query(
        `insert into betty_workforce.workforce_industry_clusters values ($1, $2)`,
        [c.person_id, c.leadership_cluster]
      );
      const result = await db.query(input.query);
      console.log(JSON.stringify(result.rows));
      await db.close();
    """
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", script],
        input=json.dumps({"query": query, "people": people, "clusters": clusters}),
        text=True,
        capture_output=True,
        check=False,
        timeout=90,
        env={**os.environ, "PGLITE_MODULE_PATH": PGLITE_MODULE},
    )
    if result.returncode:
        raise AssertionError(f"PGlite failed ({result.returncode}): {result.stderr}")
    return json.loads(result.stdout)


class JobFamilyStructureTests(unittest.TestCase):
    def test_query_matches_source_algorithm(self) -> None:
        people, clusters = fixture_rows()
        output = run_query(load_query(), people, clusters)

        def key(row: dict) -> tuple:
            return (
                row["country_code"] is not None,
                row["country_code"] or "",
                row["sector"],
            )

        raw = sorted(source_result(people, clusters), key=key)
        for row in raw:
            # Hidden buckets leave every sum, so the published links still add up to the published total.
            shown = published(row)
            self.assertEqual(
                sum(link["count"] for link in shown["group_to_family"]),
                shown["total"] or 0,
            )
            self.assertEqual(
                sum(link["count"] for link in shown["family_to_profile"]),
                shown["total"] or 0,
            )
        actual = sorted(output, key=key)
        expected = sorted((published(row) for row in raw), key=key)
        for row in actual + expected:
            row["group_to_family"].sort(key=lambda link: (link["source"], link["target"]))
            row["family_to_profile"].sort(key=lambda link: (link["source"], link["target"]))
        self.assertEqual(actual, expected)
        self.assertEqual(len(actual), 12)
        self.assertLessEqual(len(actual), 1000)
        rows = {(row["country_code"], row["sector"]): row for row in actual}
        sg_all = rows[("SG", "all")]
        group_labels = {link["source"] for link in sg_all["group_to_family"]}
        family_labels = {link["target"] for link in sg_all["group_to_family"]}
        profile_labels = {link["target"] for link in sg_all["family_to_profile"]}
        self.assertIn("Unclassified Job Family Group", group_labels)
        self.assertIn("Unclassified Job Family", family_labels)
        # "Fallback title" is a one-person bucket, so it is hidden with the other buckets under 5.
        self.assertNotIn("Fallback title", profile_labels)
        self.assertIn("Unclassified Job Profile", profile_labels)
        self.assertIn("Other Existing Group", group_labels)
        self.assertIn("Other Existing Family", family_labels)
        self.assertIn("Other Existing Profile", profile_labels)
        # The top-N cut-off is a rule of the source aggregation, so it is checked on the raw buckets.
        raw_sg_all = next(
            row for row in raw if row["country_code"] == "SG" and row["sector"] == "all"
        )
        raw_groups = {group for group, _, _ in raw_sg_all["buckets"]}
        raw_families = {family for _, family, _ in raw_sg_all["buckets"]}
        raw_profiles = {profile for _, _, profile in raw_sg_all["buckets"]}
        self.assertIn("Group 09", raw_groups)
        self.assertNotIn("Group 10", raw_groups)
        self.assertIn("Family 27", raw_families)
        self.assertNotIn("Family 28", raw_families)
        self.assertIn("Profile 35", raw_profiles)
        self.assertNotIn("Profile 36", raw_profiles)
        self.assertNotIn("Group 09", group_labels)
        self.assertNotIn("Family 27", family_labels)
        self.assertNotIn("Profile 35", profile_labels)
        self.assertTrue(sg_all["partial"])
        self.assertEqual(sg_all["total"], 20)
        self.assertEqual(sg_all["other_group_count"], 15)
        self.assertEqual(sg_all["other_family_count"], 15)
        self.assertEqual(sg_all["other_profile_count"], 15)
        self.assertIsNone(rows[("SG", "hps")]["total"])
        self.assertEqual(rows[("MY", "hps")]["total"], 0)
        self.assertIsNone(rows[("SG", "mnc")]["total"])
        self.assertIsNone(rows[("MY", "mnc")]["total"])
        self.assertIsNone(rows[("MY", "big")]["total"])
        self.assertEqual(rows[("MY", "all")]["total"], 5)
        self.assertTrue(rows[("MY", "all")]["partial"])
        self.assertIsNone(rows[(None, "all")]["total"])
        self.assertEqual(rows[(None, "hps")]["total"], 0)
        self.assertIn(
            "\tTabbed Group\t",
            {link["source"] for link in rows[("MY", "all")]["group_to_family"]},
        )
        self.assertIn(
            "\u00a0Wide Family\u00a0",
            {link["target"] for link in rows[("MY", "all")]["group_to_family"]},
        )
        self.assertIn(
            "\u2003Em Profile\u2003",
            {link["target"] for link in rows[("MY", "all")]["family_to_profile"]},
        )
        self.assertTrue(all(country != "ALL" for country, _ in rows))

    def test_a_slice_with_no_hidden_bucket_keeps_the_unfiltered_totals(self) -> None:
        # Buckets of 5 and 6 people are both visible, so the slice totals 11 as it did before suppression.
        def zz_people(group: str, count: int) -> list[dict]:
            payload = {
                "Job Family Group": group,
                "Job Family": group.replace("Group", "Family"),
                "Job Profile": group.replace("Group", "Profile"),
            }
            return [
                {
                    "person_id": f"{group}-{i}",
                    "country_code": "ZZ",
                    "worker_type": "employee",
                    "source_row_payload": payload,
                    "job_title": None,
                }
                for i in range(count)
            ]

        people, clusters = fixture_rows()
        people += zz_people("Group A", 5) + zz_people("Group B", 6)
        rows = {
            (row["country_code"], row["sector"]): row
            for row in run_query(load_query(), people, clusters)
        }
        slice_row = rows[("ZZ", "all")]
        self.assertFalse(slice_row["partial"])
        self.assertEqual(slice_row["total"], 11)
        self.assertEqual(slice_row["other_group_count"], 0)
        self.assertEqual(slice_row["other_family_count"], 0)
        self.assertEqual(slice_row["other_profile_count"], 0)
        self.assertEqual(
            sorted(
                (link["source"], link["target"], link["count"])
                for link in slice_row["group_to_family"]
            ),
            [("Group A", "Family A", 5), ("Group B", "Family B", 6)],
        )


if __name__ == "__main__":
    unittest.main()
