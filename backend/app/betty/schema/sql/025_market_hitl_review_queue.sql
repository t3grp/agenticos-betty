create or replace view betty_workforce.pending_human_review_queue as
select
  hr.human_review_id,
  case
    when hr.ai_insight_id is not null then 'ai_insight'
    else 'sector_classification'
  end as target_type,
  coalesce(hr.ai_insight_id, hr.sector_classification_id) as target_id,
  hr.review_status,
  hr.created_at as queued_at,
  ai.market_demand_summary,
  ai.talent_gap_signal,
  ai.hiring_recommendation,
  ai.human_review_queue_item,
  sc.priority_sector,
  sc.sector_confidence,
  sc.review_reason
from betty_workforce.human_reviews hr
left join betty_workforce.ai_insights ai
  on ai.ai_insight_id = hr.ai_insight_id
left join betty_workforce.sector_classifications sc
  on sc.sector_classification_id = hr.sector_classification_id
where hr.review_status in ('pending', 'needs more evidence')
order by hr.created_at asc;
