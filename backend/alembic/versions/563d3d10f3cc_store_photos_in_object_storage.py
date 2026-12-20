"""store photos in object storage

Revision ID: 563d3d10f3cc
Revises: 471fba2f673a
Create Date: 2026-12-20 02:35:52.827458
"""
from alembic import op
import sqlalchemy as sa


revision = '563d3d10f3cc'
down_revision = '471fba2f673a'
branch_labels = None
depends_on = None


def upgrade():
    # Existing rows get an empty key. Photos saved as data URLs (prototype imports)
    # are dropped: re-uploading through PUT /v1/me/photo strips their metadata.
    op.add_column('profiles', sa.Column('photo_key', sa.String(length=200), nullable=False, server_default=''))
    op.drop_column('profiles', 'photo')


def downgrade():
    op.add_column('profiles', sa.Column('photo', sa.TEXT(), autoincrement=False, nullable=False, server_default=''))
    op.drop_column('profiles', 'photo_key')
