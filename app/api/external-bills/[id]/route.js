import { getDatabases, DATABASE_ID, COLLECTIONS } from '@/lib/appwrite';
import { authorizeRole } from '@/lib/auth-session';
import { NextResponse } from 'next/server';

const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(request, { params }) {
    const { response } = await authorizeRole('admin');
    if (response) return response;

    const { id } = await params;
    if (!REQUEST_ID_PATTERN.test(id || '')) {
        return NextResponse.json({ error: 'Invalid bill reference ID' }, { status: 400 });
    }

    try {
        await getDatabases().deleteDocument(DATABASE_ID, COLLECTIONS.EXTERNAL_BILLS, id);
        return NextResponse.json({ success: true });
    } catch (error) {
        if (error?.code === 404) {
            return NextResponse.json({ error: 'Bill reference not found' }, { status: 404 });
        }
        console.error('External bill reference delete failed:', error);
        return NextResponse.json({ error: 'Unable to delete bill reference' }, { status: 500 });
    }
}
