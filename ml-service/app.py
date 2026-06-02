import os
import pickle

import numpy as np
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS
from sklearn.ensemble import RandomForestRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics.pairwise import cosine_similarity

app = Flask(__name__)
CORS(app)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PKL_CANDIDATE_PATHS = [
    os.getenv("MENTOR_RECOMMENDER_PKL"),
    os.path.join(BASE_DIR, "mentor_recommender.pkl"),
    os.path.join(BASE_DIR, "saved_model", "mentor_recommender.pkl"),
]


def load_artifacts():
    for path in PKL_CANDIDATE_PATHS:
        if path and os.path.exists(path):
            with open(path, "rb") as file:
                saved_artifacts = pickle.load(file)
            return saved_artifacts, path
    return None, None


def train_and_save_artifacts():
    csv_path = os.path.join(BASE_DIR, "mentor_student_matching_1000.csv")
    if not os.path.exists(csv_path):
        return None, None

    df = pd.read_csv(csv_path)
    if df.empty:
        return None, None

    # Normalize missing values used by the recommendation pipeline.
    for col in ["major", "career_goal", "mentor_expertise", "mentor_industry", "mentor_company", "mentor_id", "match_score"]:
        if col not in df.columns:
            return None, None
    df = df.fillna("")

    tfidf = TfidfVectorizer(stop_words="english")
    tfidf.fit(
        (
            df["major"].astype(str)
            + " "
            + df["career_goal"].astype(str)
            + " "
            + df["mentor_expertise"].astype(str)
            + " "
            + df["mentor_industry"].astype(str)
        ).tolist()
    )

    le_major = LabelEncoder()
    le_industry = LabelEncoder()
    le_mentor = LabelEncoder()
    le_major.fit(df["major"].astype(str))
    le_industry.fit(df["mentor_industry"].astype(str))
    le_mentor.fit(df["mentor_id"].astype(str))

    student_texts = (df["major"].astype(str) + " " + df["career_goal"].astype(str)).tolist()
    mentor_texts = (df["mentor_expertise"].astype(str) + " " + df["mentor_industry"].astype(str)).tolist()
    student_vec = tfidf.transform(student_texts)
    mentor_vec = tfidf.transform(mentor_texts)
    cosine_scores = np.asarray(student_vec.multiply(mentor_vec).sum(axis=1)).ravel()

    features = pd.DataFrame(
        {
            "maj_e": le_major.transform(df["major"].astype(str)),
            "ind_e": le_industry.transform(df["mentor_industry"].astype(str)),
            "men_e": le_mentor.transform(df["mentor_id"].astype(str)),
            "cos": cosine_scores,
        }
    )
    target = pd.to_numeric(df["match_score"], errors="coerce").fillna(0).clip(0, 100)

    best_model = RandomForestRegressor(n_estimators=200, random_state=42)
    best_model.fit(features, target)

    mentor_profiles = (
        df[
            [
                "mentor_id",
                "mentor_name",
                "mentor_expertise",
                "mentor_industry",
                "mentor_company",
            ]
        ]
        .drop_duplicates(subset=["mentor_id"])
        .rename(
            columns={
                "mentor_name": "name",
                "mentor_expertise": "expertise",
                "mentor_industry": "industry",
                "mentor_company": "company",
            }
        )
        .to_dict(orient="records")
    )

    artifacts = {
        "best_model": best_model,
        "tfidf": tfidf,
        "le_major": le_major,
        "le_industry": le_industry,
        "le_mentor": le_mentor,
        "mentor_profiles": mentor_profiles,
    }

    generated_dir = os.path.join(BASE_DIR, "saved_model")
    os.makedirs(generated_dir, exist_ok=True)
    generated_path = os.path.join(generated_dir, "mentor_recommender.pkl")
    with open(generated_path, "wb") as f:
        pickle.dump(artifacts, f)

    return artifacts, generated_path


saved, LOADED_PKL_PATH = load_artifacts()
if saved is None:
    saved, LOADED_PKL_PATH = train_and_save_artifacts()
model_ready = saved is not None

if model_ready:
    best_model = saved["best_model"]
    tfidf = saved["tfidf"]
    le_major = saved["le_major"]
    le_industry = saved["le_industry"]
    le_mentor = saved["le_mentor"]
    mentor_profiles = saved["mentor_profiles"]


def safe_encode(encoder, value):
    return encoder.transform([value])[0] if value in encoder.classes_ else -1


@app.route("/predict", methods=["POST"])
def predict():
    if not model_ready:
        return (
            jsonify(
                {
                    "error": "model_not_loaded",
                    "message": "mentor_recommender.pkl not found. Place it in ml-service/ or ml-service/saved_model/.",
                }
            ),
            503,
        )

    payload = request.get_json(silent=True) or {}
    major = (payload.get("major") or "").strip()
    career_goal = (payload.get("career_goal") or "").strip()
    skill = (payload.get("skill") or "").strip()

    if not major and not career_goal and not skill:
        return jsonify({"error": "Provide at least one of 'major', 'career_goal', or 'skill'"}), 400

    # Skill-first recommendation query for student search UX.
    student_text = skill if skill else " ".join(part for part in [major, career_goal] if part)
    if not student_text:
        student_text = " ".join(part for part in [major, career_goal, skill] if part)
    student_vec = tfidf.transform([student_text])
    results = []

    for _, mentor in pd.DataFrame(mentor_profiles).iterrows():
        mentor_text = f"{mentor.get('expertise', '')} {mentor.get('industry', '')}"
        mentor_vec = tfidf.transform([mentor_text])
        cos = float(cosine_similarity(student_vec, mentor_vec)[0][0])

        maj_e = safe_encode(le_major, major)
        ind_e = safe_encode(le_industry, mentor.get("industry", ""))
        men_e = safe_encode(le_mentor, str(mentor.get("mentor_id", "")))

        feature_aliases = {
            "maj_e": maj_e,
            "major_enc": maj_e,
            "ind_e": ind_e,
            "industry_enc": ind_e,
            "men_e": men_e,
            "mentor_enc": men_e,
            "cos": cos,
            "cosine_sim": cos,
        }
        model_feature_names = list(getattr(best_model, "feature_names_in_", []))
        if model_feature_names:
            features_row = pd.DataFrame(
                [{name: feature_aliases.get(name, 0) for name in model_feature_names}]
            )
        else:
            features_row = pd.DataFrame([{"maj_e": maj_e, "ind_e": ind_e, "men_e": men_e, "cos": cos}])
        ml_score = float(best_model.predict(features_row)[0])
        ml_score = float(np.clip(ml_score, 0, 100))
        final_score = round(0.6 * ml_score + 0.4 * cos * 100, 1)

        results.append(
            {
                "mentorId": mentor.get("mentor_id"),
                "name": mentor.get("name", "") or mentor.get("mentor_name", ""),
                "expertise": mentor.get("expertise", "") or mentor.get("mentor_expertise", ""),
                "industry": mentor.get("industry", "") or mentor.get("mentor_industry", ""),
                "company": mentor.get("company", "") or mentor.get("mentor_company", ""),
                "matchScore": final_score,
            }
        )

    top_results = sorted(results, key=lambda item: item["matchScore"], reverse=True)[:5]
    return jsonify(top_results)


@app.route("/health", methods=["GET"])
def health():
    return jsonify(
        {
            "status": "ok",
            "service": "mentor-ml",
            "model_ready": model_ready,
            "pkl_path": LOADED_PKL_PATH,
        }
    )


if __name__ == "__main__":
    app.run(port=5001, debug=False, use_reloader=False)
