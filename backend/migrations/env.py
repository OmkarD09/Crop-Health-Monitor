"""Run handwritten migrations on the local database or an injected test connection."""
from alembic import context
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app.database import connect


def migrate(connection):
    context.configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


provided = context.config.attributes.get("connection")
if provided is None:
    engine = create_engine("postgresql+psycopg://", creator=connect, poolclass=NullPool)
    with engine.connect() as connection:
        migrate(connection)
else:
    migrate(provided)
