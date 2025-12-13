# Agent Instructions for InitialCollection Project

## Project Context
This project contains machine learning tutorials and experiments, specifically focused on Spotify data classification. The codebase primarily uses Jupyter notebooks for interactive data analysis and model development.

## Technology Stack
- **Language**: Python 3.6+
- **Data Processing**: pandas, numpy
- **Machine Learning**: scikit-learn
- **Deep Learning**: TensorFlow/Keras
- **Visualization**: matplotlib, seaborn
- **Environment**: Jupyter Notebooks

## Development Guidelines

### Code Quality
- Write clean, readable Python code following PEP 8
- Use descriptive variable and function names
- Add comments for complex logic
- Include docstrings for functions and classes
- Maintain consistent code formatting

### Data Science Workflow
1. **Data Loading**: Always validate data structure and check for missing values
2. **Exploration**: Perform exploratory data analysis before modeling
3. **Preprocessing**: Handle missing values, encode categorical variables, scale features
4. **Modeling**: Start with simple baselines, then iterate to more complex models
5. **Evaluation**: Use appropriate metrics and cross-validation
6. **Documentation**: Document findings and decisions

### Notebook Best Practices
- Use markdown cells to explain methodology and findings
- Keep code cells focused and well-commented
- Organize notebooks in logical sections
- Include visualizations to support analysis
- Save important outputs and results

### Model Development
- Use train/test splits with fixed random seeds for reproducibility
- Implement early stopping to prevent overfitting
- Save model checkpoints during training
- Track and compare multiple model architectures
- Document hyperparameters and their rationale

### File Management
- Data files: Keep in root or `data/` directory
- Models: Save in `models/` directory
- Visualizations: Store in `figures/` or `plots/` directory
- Use descriptive, meaningful filenames

### Error Handling
- Validate inputs before processing
- Use try-except blocks for file operations
- Provide clear error messages
- Handle edge cases gracefully

### Performance
- Prefer vectorized operations (pandas/numpy) over loops
- Monitor memory usage with large datasets
- Optimize batch sizes for model training
- Leverage GPU when available

## Common Patterns

### Data Validation
```python
# Check for missing values
print(data.isnull().sum())

# Validate data shape
assert data.shape[0] > 0, "Dataset is empty"

# Check data types
print(data.dtypes)
```

### Model Training
```python
# Always set random seeds for reproducibility
np.random.seed(42)
tf.random.set_seed(42)

# Use early stopping
early_stopping = EarlyStopping(monitor='val_loss', patience=5)

# Save model checkpoints
checkpoint = ModelCheckpoint('best_model.h5', save_best_only=True)
```

### Visualization
- Always include titles, axis labels, and legends
- Use appropriate plot types for the data
- Save figures with descriptive names
- Maintain consistent styling

## Dependencies
- Document all required packages in requirements.txt
- Specify version numbers for reproducibility
- Note any special installation requirements

## Documentation Standards
- Comment complex algorithms and statistical methods
- Document assumptions and design decisions
- Include references to external resources
- Update README with project status and usage

## When Making Changes
- Test code in notebook cells before finalizing
- Verify data integrity after transformations
- Check model performance metrics
- Ensure visualizations are clear and informative
- Update documentation as needed

