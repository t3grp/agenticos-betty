"""Keep the BEE stage model aligned with its published migration."""

from app.db.models.bee_stage import BeeStageBatch


def test_stage_batch_indexes_match_the_published_migration() -> None:
    indexes = {
        tuple(column.name for column in index.columns): index.name
        for index in BeeStageBatch.__table__.indexes
    }

    assert indexes == {
        ("organization_id",): "ix_bee_stage_batches_organization_id",
        ("expires_at",): "ix_bee_stage_batches_expires_at",
    }
