from flask import Flask, request, jsonify, session, render_template
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime
import os

app = Flask(__name__)
app.secret_key = os.environ.get('SECRET_KEY', 'love-secret-change-in-production')

basedir = os.path.abspath(os.path.dirname(__file__))
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(basedir, 'love.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)

# ============================================================
# مدل دیتابیس
# ============================================================
class User(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(50), unique=True, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    lat = db.Column(db.Float, nullable=True)
    lng = db.Column(db.Float, nullable=True)
    speed = db.Column(db.Float, nullable=True) # سرعت به متر بر ثانیه
    battery = db.Column(db.Integer, nullable=True) # درصد شارژ
    location_updated = db.Column(db.DateTime, nullable=True)

# ============================================================
# توابع کمکی
# ============================================================
def current_user():
    uid = session.get('user_id')
    return User.query.get(uid) if uid else None

def user_to_dict(u):
    return {
        'name': u.name,
        'lat': u.lat,
        'lng': u.lng,
        'speed': u.speed or 0,
        'battery': u.battery if u.battery is not None else 100,
        'updated_at': u.location_updated.isoformat() if u.location_updated else None
    }

# ============================================================
# Routes
# ============================================================
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/me')
def api_me():
    u = current_user()
    if not u:
        return jsonify({'authenticated': False})
    return jsonify({'authenticated': True, 'id': u.id, 'name': u.name})

@app.route('/api/enter', methods=['POST'])
def api_enter():
    data = request.get_json() or {}
    name = (data.get('name') or '').strip()

    if len(name) < 2:
        return jsonify({'error': 'اسم باید حداقل ۲ حرف باشد'}), 400
    if len(name) > 30:
        return jsonify({'error': 'اسم خیلی بلند است'}), 400

    existing = User.query.filter_by(name=name).first()
    if existing:
        session['user_id'] = existing.id
        return jsonify({'ok': True, 'name': existing.name, 'mode': 'login'})

    if User.query.count() >= 2:
        return jsonify({'error': 'ظرفیت این سایت ۲ نفر است'}), 400

    u = User(name=name)
    db.session.add(u)
    db.session.commit()
    session['user_id'] = u.id
    return jsonify({'ok': True, 'name': u.name, 'mode': 'register'})

@app.route('/api/logout', methods=['POST'])
def api_logout():
    session.clear()
    return jsonify({'ok': True})

@app.route('/api/location', methods=['POST'])
def api_location():
    u = current_user()
    if not u:
        return jsonify({'error': 'unauthorized'}), 401

    data = request.get_json() or {}
    try:
        u.lat = float(data.get('lat'))
        u.lng = float(data.get('lng'))
        
        # سرعت (اگر مرورگر داد)
        if data.get('speed') is not None:
            u.speed = float(data.get('speed'))
            
        # درصد باتری
        if data.get('battery') is not None:
            u.battery = int(data.get('battery'))
            
        u.location_updated = datetime.utcnow()
        db.session.commit()
    except (KeyError, ValueError, TypeError) as e:
        return jsonify({'error': 'داده نامعتبر'}), 400

    return jsonify({'ok': True})

@app.route('/api/couple-location')
def api_couple_location():
    u = current_user()
    if not u:
        return jsonify({'error': 'unauthorized'}), 401

    others = User.query.filter(User.id != u.id).all()
    return jsonify({
        'me': user_to_dict(u),
        'others': [user_to_dict(o) for o in others]
    })

with app.app_context():
    db.create_all()

if __name__ == '__main__':
    print('\n🌌 سایت Love در حال اجراست...')
    print('   → http://localhost:5000\n')
    app.run(host='0.0.0.0', port=5000, debug=True)