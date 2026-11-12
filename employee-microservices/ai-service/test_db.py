from app.database import test_database_connection

try:
    version = test_database_connection()
    print("Neon database connection successful!")
    print("PostgreSQL version:", version)

except Exception as error:
    print("Database connection failed!")
    print("Error:", error)