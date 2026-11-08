-- 078 Full Glassdoor review fields.
--
-- m4_glassdoor_reviews (019) was shaped around the 100-row Singapore workbook
-- and kept only the core review text and ratings. The October 2026 Apify
-- scrape (dataset_glassdoor-reviews-scraper_2026-10-02) carries more per
-- review: employment status, job ending year, Glassdoor job title and
-- location ids, helpful votes, original-language text, Accenture HR
-- responses and scrape metadata.
--
-- These columns hold those fields so nothing in the scrape is dropped on
-- load. raw_record keeps the untouched scraper object for anything not
-- broken out. All columns are nullable; rows from earlier loads keep nulls.

alter table betty_workforce.m4_glassdoor_reviews
  add column if not exists employment_status text,
  add column if not exists job_ending_year integer,
  add column if not exists job_title_id bigint,
  add column if not exists location_id bigint,
  add column if not exists location_type text,
  add column if not exists division_name text,
  add column if not exists division_link text,
  add column if not exists helpful_count integer,
  add column if not exists unhelpful_count integer,
  add column if not exists is_featured boolean,
  add column if not exists original_language_code text,
  add column if not exists summary_original text,
  add column if not exists pros_original text,
  add column if not exists cons_original text,
  add column if not exists advice_original text,
  add column if not exists employer_id integer,
  add column if not exists employer_name text,
  add column if not exists has_employer_response boolean,
  add column if not exists employer_responses jsonb,
  add column if not exists is_covid19 boolean,
  add column if not exists is_legal boolean,
  add column if not exists is_language_mismatch boolean,
  add column if not exists flagging_disabled boolean,
  add column if not exists translation_method text,
  add column if not exists related_structures jsonb,
  add column if not exists review_detail_path text,
  add column if not exists glassdoor_tld_id integer,
  add column if not exists scraped_at timestamptz,
  add column if not exists raw_record jsonb;
