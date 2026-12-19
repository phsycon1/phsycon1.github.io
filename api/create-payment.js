export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
    }

    try {
        const { order_id, amount, customer_name, customer_email, description, method_id } = req.body || {};

        if (!order_id || !amount) {
            return res.status(400).json({ ok: false, message: 'order_id dan amount wajib diisi.' });
        }

        // Ambil API Key dari Environment Variables Vercel (ARIE_API_KEY atau fallback PAYCAT_API_KEY)
        const apiKey = 'tpk_107d4ccab88ccb645277ea9538ecbef7810ae92c';
        const createUrl = 'https://notif.ariepulsa.com/api/create.php';
        console.log('apiKey:', apiKey);

        if (!apiKey) {
            return res.status(500).json({
                ok: false,
                message: 'ARIE_API_KEY belum diatur di Environment Variables Vercel.'
            });
        }

        // Pastikan amount berupa bilangan bulat rupiah (tanpa titik/koma) sesuai aturan API
        const intAmount = Math.round(Number(amount));
        if (!Number.isFinite(intAmount) || intAmount < 1000 || intAmount > 10000000) {
            return res.status(422).json({
                ok: false,
                message: 'Nominal tagihan harus bilangan bulat antara Rp1.000 dan Rp10.000.000.'
            });
        }

        // Susun payload JSON sesuai dokumentasi resmi notif.ariepulsa.com
        const payload = {
            order_id: String(order_id).trim(),
            amount: intAmount,
            customer_name: (customer_name || 'Wali Murid TK Pelangi').slice(0, 120),
            description: (description || `Pembayaran ${order_id}`).slice(0, 255)
        };
        if (customer_email) {
            payload.customer_email = String(customer_email).slice(0, 190);
        }
        if (method_id !== undefined && method_id !== null && method_id !== '') {
            payload.method_id = Number(method_id);
        }
        
        const response = await fetch(createUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-API-Key': apiKey
            },
            body: JSON.stringify(payload)
        });

        const rawText = await response.text();
        console.log('rawText:',rawText);
        let json = {};
        try {
            json = JSON.parse(rawText);
        } catch (e) {
            json = { success: false, message: 'bukan format JSON.', raw: rawText };
        }

        if (!response.ok || json?.success !== true) {
            return res.status(response.ok ? 400 : response.status).json({
                ok: false,
                message: json?.message || 'Gagal membuat tagihan di notif.ariepulsa.com.',
                raw: json
            });
        }

        const payUrl = json?.data?.pay_url || null;

        return res.status(200).json({
            ok: true,
            payment_url: payUrl,
            invoice_id: json?.data?.invoice_id || null,
            existing: Boolean(json?.existing),
            data: json.data
        });
        
    } catch (err) {
        console.error('Error create payment notif.ariepulsa.com:', err);
        return res.status(500).json({ ok: false, message: err.message });
    }
}
