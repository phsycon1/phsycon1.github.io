export default async function handler(req, res) {
    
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
