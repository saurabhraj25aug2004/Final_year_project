import { useCallback, useEffect, useRef, useState } from 'react';
import { mentorshipAPI } from '../utils/api';

const STOP_WORDS = new Set([
  'and', 'or', 'the', 'a', 'an', 'to', 'for', 'in', 'on', 'with', 'of', 'by', 'at',
  'from', 'is', 'are', 'be', 'as', 'into', 'over', 'under', 'through', 'using',
]);

const SKILL_SYNONYMS = {
  ai: ['artificial intelligence', 'machine learning', 'ml'],
  ml: ['machine learning', 'artificial intelligence', 'ai'],
  javascript: ['js', 'node', 'react'],
  js: ['javascript', 'node', 'react'],
  react: ['reactjs', 'frontend', 'javascript'],
  python: ['django', 'flask', 'data science'],
  java: ['spring', 'backend'],
  cloud: ['aws', 'azure', 'gcp', 'devops'],
  devops: ['cloud', 'docker', 'kubernetes', 'ci/cd'],
  data: ['analytics', 'sql', 'python', 'machine learning'],
};

const normalizeText = (value) => String(value || '').toLowerCase().trim();

const tokenize = (value) =>
  normalizeText(value)
    .split(/[^a-z0-9+#.]+/g)
    .filter((token) => token && token.length > 1 && !STOP_WORDS.has(token));

const useMLRecommendations = (skill = '') => {
  const [recommendations, setRecommendations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [mlUnavailable, setMlUnavailable] = useState(false);
  const cancelledRef = useRef(false);
  const mlRetryAtRef = useRef(0);

  const rankMentorsBySkill = useCallback((mentors) => {
    const normalizedSkill = normalizeText(skill);
    const skillTokens = tokenize(normalizedSkill);
    const isSkillQuery = normalizedSkill.length > 0;

    const getMentorText = (mentor) => {
      const expertise = Array.isArray(mentor.expertise) ? mentor.expertise.join(' ') : mentor.expertise || '';
      return normalizeText(`${expertise} ${mentor.position || ''} ${mentor.company || ''} ${mentor.major || ''}`);
    };

    const getExpandedSkillTokens = () => {
      const expanded = new Set(skillTokens);
      skillTokens.forEach((token) => {
        const synonyms = SKILL_SYNONYMS[token] || [];
        synonyms.forEach((synonym) => {
          tokenize(synonym).forEach((t) => expanded.add(t));
        });
      });
      return [...expanded];
    };

    const expandedSkillTokens = getExpandedSkillTokens();

    return mentors
      .map((mentor) => {
        const text = getMentorText(mentor);
        const mentorTokens = new Set(tokenize(text));
        let score = 0;
        const matchedSkills = new Set();

        if (isSkillQuery) {
          if (text.includes(normalizedSkill)) {
            score += 70;
            matchedSkills.add(normalizedSkill);
          }

          skillTokens.forEach((token) => {
            if (mentorTokens.has(token) || text.includes(token)) {
              score += 18;
              matchedSkills.add(token);
            }
          });

          expandedSkillTokens.forEach((token) => {
            if (skillTokens.includes(token)) return;
            if (mentorTokens.has(token) || text.includes(token)) {
              score += 7;
              matchedSkills.add(token);
            }
          });

          const overlapCount = skillTokens.filter((token) => mentorTokens.has(token)).length;
          if (skillTokens.length > 0) {
            score += Math.round((overlapCount / skillTokens.length) * 20);
          }
        } else {
          // If no skill query, prioritize mentors with richer expertise data.
          score += mentorTokens.size;
        }

        return { mentor, score, matchedSkills: [...matchedSkills] };
      })
      .filter((item) => !isSkillQuery || item.score >= 10)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map(({ mentor, score, matchedSkills }) => ({
        mentorId: mentor._id,
        name: mentor.name || 'Mentor',
        expertise: Array.isArray(mentor.expertise) ? mentor.expertise.join(', ') : mentor.expertise || '',
        industry: mentor.position || mentor.major || '',
        company: mentor.company || '',
        matchScore: isSkillQuery ? Math.min(99, score) : null,
        matchedSkills: matchedSkills.slice(0, 4),
        source: 'skill_match',
      }));
  }, [skill]);

  const fetchRecommendations = useCallback(async () => {
    if (!cancelledRef.current) {
      setLoading(true);
      setError(null);
      setNeedsProfile(false);
      setMlUnavailable(false);
    }

    const fetchFallbackRecommendations = async (primaryError = null) => {
      try {
        const fallbackResponse = await mentorshipAPI.getAvailableMentors({
          limit: 80,
          ...(skill.trim() ? { search: skill.trim() } : {}),
        });
        const mentors = Array.isArray(fallbackResponse.data?.mentors) ? fallbackResponse.data.mentors : [];
        const rankedRecommendations = rankMentorsBySkill(mentors);
        if (!cancelledRef.current) {
          setRecommendations(rankedRecommendations);
          setError(null);
        }
      } catch (fallbackErr) {
        if (cancelledRef.current) return;
        setError(
          fallbackErr?.response?.data?.message ||
            primaryError?.response?.data?.message ||
            fallbackErr?.message ||
            primaryError?.message ||
            'Failed to fetch mentor recommendations'
        );
        setRecommendations([]);
      }
    };

    if (Date.now() < mlRetryAtRef.current) {
      await fetchFallbackRecommendations();
      if (!cancelledRef.current) {
        setLoading(false);
      }
      return;
    }

    try {
      const mlResponse = await mentorshipAPI.getMLRecommendations(
        skill.trim() ? { skill: skill.trim() } : {}
      );
      const mlRecommendations = Array.isArray(mlResponse?.data) ? mlResponse.data : [];

      if (!cancelledRef.current) {
        setRecommendations(mlRecommendations);
      }
    } catch (err) {
      if (cancelledRef.current) return;

      const serverError = err?.response?.data?.error;
      if (serverError === 'complete_profile') {
        setNeedsProfile(true);
      }
      if (serverError === 'ml_unavailable') {
        setMlUnavailable(true);
        mlRetryAtRef.current = Date.now() + 60 * 1000;
      }
      if (err?.response?.status >= 500) {
        mlRetryAtRef.current = Date.now() + 30 * 1000;
      }

      // Keep recommendations working via deterministic skill matching
      // when ML service/model is unavailable.
      await fetchFallbackRecommendations(err);
    } finally {
      if (!cancelledRef.current) {
        setLoading(false);
      }
    }
  }, [rankMentorsBySkill]);

  useEffect(() => {
    cancelledRef.current = false;
    fetchRecommendations();

    return () => {
      cancelledRef.current = true;
    };
  }, [fetchRecommendations]);

  return {
    recommendations,
    loading,
    error,
    needsProfile,
    mlUnavailable,
    refetch: fetchRecommendations,
  };
};

export default useMLRecommendations;
