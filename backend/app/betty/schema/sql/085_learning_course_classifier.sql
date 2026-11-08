-- 085 Course-aware classifier for the M3 Learning Coverage Mix.
--
-- 075 restored classify_capability_text() on course titles, but that
-- classifier was built for skill names. On prod (2026-10-02) it left 196,833
-- of 282,005 enrolments (70%) in "Low Signal Unmapped". The bulk are
-- mandatory compliance, information-security-awareness and onboarding
-- courses ("COBE Insights", "IS Advocate", "NJX", "Spot the Scam"), plus
-- AI-vendor titles ("Anthropic Claude 101", "M365 Copilot") and industry
-- primers whose "Overview" suffix trips the low-signal rule.
--
-- classify_learning_course_text() runs course-specific rules first, then
-- falls back to classify_capability_text() with "overview" stripped. The
-- mandatory-training groups are learning-only categories: they are NOT
-- production_capabilities rows and use status 'auto_classified_non_capability',
-- so skill readiness (which calls classify_capability_text directly) is
-- unchanged. Only refresh_dashboard_learning_capability_rollup() switches over.

create or replace function betty_workforce.classify_learning_course_text(course_title text)
returns table (
  capability_key text,
  display_name text,
  classification_status text,
  classification_confidence text,
  classification_rule_version text,
  classification_rationale text,
  source_signal text
)
language sql
stable
as $$
  with normalized as (
    select betty_workforce.normalize_capability_signal(course_title) as signal
  ),
  rule as (
    select case
             when signal ~ '\m(cyberverse|secure coding|securing delivery|git secure|vulnerability)\M' then 'CYBERSECURITY'
             when signal ~ '\m(is advocate|is through the ages|information security|phishing|scam|guard the gold|protect with permissions|lock and roll|share with care|working securely|workstation tune up|sense and send|infinite scroll|client data protection|cdp insiders)' then 'LEARNING_SECURITY_AWARENESS'
             when signal ~ '\m(cobe|code of business ethics|living our code|integrity|working with governments|conduct counts|unconscious bias|traveling internationally|travelling internationally|doing the right thing|culture matters|how we do business|compliance|ethics|anti-corruption|anti corruption|reach out)\M' then 'LEARNING_COMPLIANCE_ETHICS'
             when signal ~ '\m(njx|new joiner|orientation|polaris chapter|mmp school|immersion|understanding self team|onboarding|induction)\M' then 'LEARNING_ONBOARDING'
             when signal ~ '\m(claude|anthropic|copilot|chatgpt|openai|gemini|nvidia|fde)\M' then 'AI_ADOPTION'
             when signal ~ '\m(telecommunications|telco|utilities|energy|retail|consumer goods|healthcare|hospitals|oil gas|chemicals|semiconductor|government 101|software overview)\M' then 'INDUSTRY_EXPERTISE'
             when signal ~ '\m(contracting|contract|proposal|deal)\M' then 'COMMERCIAL_ACUMEN'
             when signal ~ '\m(gofluent|business english|writing|critical thinking|emotional intelligence|talent discussions)\M' then 'LEADERSHIP_COMMUNICATION'
             when signal ~ '\m(delivery fundamentals|delivery lead fundamentals|delivery methods|method one|managing requirements)\M' then 'AGILE_DELIVERY'
             else null
           end as rule_key,
           signal
    from normalized
  )
  select r.rule_key,
         coalesce(pc.display_name,
                  case r.rule_key
                    when 'LEARNING_SECURITY_AWARENESS' then 'Security Awareness (mandatory)'
                    when 'LEARNING_COMPLIANCE_ETHICS' then 'Compliance and Ethics (mandatory)'
                    when 'LEARNING_ONBOARDING' then 'Onboarding and Orientation'
                  end),
         case when pc.capability_key is null then 'auto_classified_non_capability' else 'auto_classified' end,
         'medium',
         'learning-course-v1',
         case when pc.capability_key is null
              then 'Course matched a mandatory or onboarding learning rule; not a capability.'
              else pc.display_name || ' learning course rule matched.'
         end,
         r.signal
  from rule r
  left join betty_workforce.production_capabilities pc on pc.capability_key = r.rule_key
  where r.rule_key is not null
  union all
  select c.*
  from rule r
  cross join lateral betty_workforce.classify_capability_text(
    regexp_replace(coalesce(course_title, ''), '\moverview\M', ' ', 'gi')
  ) c
  where r.rule_key is null
$$;

-- Same body as 075 except the classifier call and the rank tiebreak (real
-- capabilities, then mandatory/onboarding groups, then unmapped).
create or replace function betty_workforce.refresh_dashboard_learning_capability_rollup()
returns void
language plpgsql
as $$
declare
  refreshed_at_value timestamptz := now();
begin
  delete from betty_workforce.dashboard_learning_capability_rollup;

  insert into betty_workforce.dashboard_learning_capability_rollup (
    country_code,
    capability_category,
    capability_confidence,
    capability_rationale,
    capability_review_status,
    enrolment_count,
    rank_order,
    refreshed_at,
    capability_key,
    classification_status,
    classification_rule_version,
    source_signal
  )
  with scopes(country_code) as (
    values (null::text), ('SG'), ('TH'), ('MY'), ('ID')
  ),
  course_classes as (
    select cr.course_id, c.*
    from betty_workforce.courses cr
    cross join lateral betty_workforce.classify_learning_course_text(coalesce(cr.course_title, '')) c
  ),
  classified as (
    select s.country_code,
           cc.capability_key,
           cc.display_name,
           cc.classification_status,
           cc.classification_confidence,
           cc.classification_rule_version,
           cc.classification_rationale,
           -- One example signal per group; the raw signal is per course.
           min(cc.source_signal) as source_signal,
           count(*)::int as enrolment_count
    from scopes s
    join betty_workforce.learning_enrolments le on true
    join course_classes cc using (course_id)
    left join betty_workforce.people p using (person_id)
    where (p.person_id is null and s.country_code is null)
       or (p.worker_type = 'employee' and (s.country_code is null or p.country_code = s.country_code))
    group by 1, 2, 3, 4, 5, 6, 7
  ),
  ranked as (
    select *,
           row_number() over (
             partition by country_code
             order by case classification_status
                        when 'auto_classified' then 0
                        when 'auto_classified_non_capability' then 1
                        else 2
                      end,
                      enrolment_count desc,
                      display_name
           ) as rank_order
    from classified
  )
  select country_code,
         display_name,
         classification_confidence,
         classification_rationale,
         classification_status,
         enrolment_count,
         rank_order,
         refreshed_at_value,
         capability_key,
         classification_status,
         classification_rule_version,
         source_signal
  from ranked
  where rank_order <= 20;
end;
$$;

select betty_workforce.refresh_dashboard_learning_capability_rollup();
