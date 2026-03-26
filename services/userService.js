const { addQueryParam, fetchApiData, API_BASE_URL } = require('./api');

/**
 * Fetches the full details for the user associated with the given token.
 * @param {string} token The user's authentication token.
 * @returns {Promise<object>} The user object from the API.
 */
async function getCurrentUser(token) {
  const baseUrl = `${API_BASE_URL}/users/current`;
  const query = [];
  addQueryParam(query, "token", token);
  const url = `${baseUrl}?${query.join('&')}`;

  const jsonData = await fetchApiData(url, "Ошибка API (Текущий пользователь)");

  if (!jsonData.item) {
    throw new Error('Не удалось получить данные пользователя. Ответ API не содержит поле item.');
  }

  return jsonData.item;
}

module.exports = { getCurrentUser };