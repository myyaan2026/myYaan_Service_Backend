const errorHandling = (err, req, res, next) => {
    console.error("API Error:", err.stack || err);
    let statusCode = err.status || err.statusCode || 500;
    let message = err.message || "Something went wrong";

    if (err.type === "entity.too.large" || statusCode === 413 || err.code === "LIMIT_FILE_SIZE") {
        statusCode = 400;
        message = "Image is too large. Please upload an image less than 4 MB.";
    }

    res.status(statusCode).json({
        status: statusCode,
        message,
        data: null,
        error: message,
    });
};

export default errorHandling;
