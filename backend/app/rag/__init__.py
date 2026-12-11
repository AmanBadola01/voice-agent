# RAG package: document reading (documents) + ChromaDB store (store).
# Import from the submodules directly, so reading files never loads ChromaDB:
#   from app.rag.documents import load_chunks
#   from app.rag.store import RagStore
