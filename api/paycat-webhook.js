import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
    // Mendukung POST (form/JSON) maupun GET (query) sesuai pengaturan webhook di notif.ariepulsa.com
    if (req.method !== 'POST' && req.method !== 'GET') {
        return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
    }

    try {
        const f = req.method === 'GET' ? (req.query || {}) : (req.body || {});
        console.log('Webhook notif.ariepulsa.com diterima:', JSON.stringify(f));

        // 1. Verifikasi tanda tangan HMAC-SHA256 jika ARIE_WEBHOOK_SECRET diset di Vercel
        const webhookSecret = process.env.ARIE_WEBHOOK_SECRET;
        if (webhookSecret) {
            const signString = [f.invoice_id, f.order_id, f.status, f.amount, f.timestamp].join('|');
            const expectedSig = crypto
                .createHmac('sha256', webhookSecret)
                .update(signString)
                .digest('hex');

            const receivedSig = typeof f.signature === 'string' ? f.signature : '';
            const isSigValid =
                receivedSig.length === expectedSig.length &&
                crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(receivedSig));

            const isTimeValid = Math.abs(Date.now() / 1000 - Number(f.timestamp)) <= 600;

            if (!isSigValid || !isTimeValid) {
                console.warn('Webhook ditolak: signature tidak valid atau timestamp kedaluwarsa.');
                return res.status(403).send('tanda tangan salah');
            }
        }

        // 2. Tangani tombol "Kirim webhook uji" dari halaman Integrasi
        if (f.event === 'test') {
            return res.status(200).send('OK');
        }

        const orderId = f.order_id;
        const rawStatus = String(f.status || '').toLowerCase();

        if (!orderId) {
            return res.status(400).json({ ok: false, message: 'order_id tidak ditemukan' });
        }

        // Abaikan pembaruan database jika status belum paid (mis. expired)
        if (rawStatus !== 'paid') {
            return res.status(200).send('OK');
        }

        // 3. Koneksi ke Supabase dari Environment Variables Vercel
        const supabaseUrl = process.env.SUPABASE_URL;
        const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

        if (!supabaseUrl || !supabaseKey) {
            return res.status(500).json({ ok: false, message: 'Environment variable Supabase belum diset di Vercel.' });
        }

        const supabase = createClient(supabaseUrl, supabaseKey);
        const paidAtText = f.paid_at || new Date().toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
        const metodeText = f.metode ? `${f.metode} (Otomatis)` : 'QRIS / Transfer (Otomatis)';

        const updatePayload = {
            status: 'paid',
            paid_date: `Lunas ${paidAtText}`,
            method: metodeText
        };

        // Perbarui tabel SPP (lewati jika sudah lunas agar idempoten)
        const { data: sppUpdated } = await supabase
            .from('spp_payments')
            .update(updatePayload)
            .eq('unique_code', orderId)
            .neq('status', 'paid')
            .select();

        // Jika bukan SPP, perbarui tabel Cicilan Uang Gedung
        const { data: bldUpdated } = await supabase
            .from('building_installments')
            .update(updatePayload)
            .eq('unique_code', orderId)
            .neq('status', 'paid')
            .select();

        const updatedCount = (sppUpdated?.length || 0) + (bldUpdated?.length || 0);

        // 4. Kirim notifikasi lunas otomatis ke Telegram Admin TU (jika dikonfigurasi)
        const tgToken = process.env.TG_BOT_TOKEN;
        const tgChatId = process.env.TG_CHAT_ID;
        if (tgToken && tgChatId && updatedCount > 0) {
            const jenis = (sppUpdated && sppUpdated.length > 0)
                ? `SPP ${sppUpdated[0].month_label}`
                : 'Cicilan Uang Gedung';
            const totalBayar = f.total ? `Rp ${Number(f.total).toLocaleString('id-ID')}` : '-';

            await fetch(`https://api.telegram.org/bot${encodeURIComponent(tgToken)}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: tgChatId,
                    text: `Pembayaran LUNAS Otomatis (notif.ariepulsa.com)\nJenis: ${jenis}\nKode Unik: ${orderId}\nMetode: ${f.metode || '-'}\nTotal Dibayar: ${totalBayar}\nWaktu: ${paidAtText}`
                })
            });
        }

        // Wajib balas HTTP 200 OK dalam 8 detik
        return res.status(200).send('OK');
    } catch (err) {
        console.error('Error webhook notif.ariepulsa.com:', err);
        return res.status(500).json({ ok: false, message: err.message });
    }
}
