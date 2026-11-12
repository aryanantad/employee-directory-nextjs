from app.services.ingestion import ingest_document

try:
    document_id = ingest_document(
        file_path="documents/test_policy.txt",
        title="Test Company Leave Policy",
        uploaded_by="local-test",
        allowed_roles=["employee", "manager", "hr"],
    )

    print("Document ingestion successful!")
    print("Document ID:", document_id)

except Exception as error:
    print("Document ingestion failed!")
    print("Error:", error)